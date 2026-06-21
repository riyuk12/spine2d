/**
 * Dexie-backed IndexedDB persistence.
 *
 *  - Stores the current document under its ID.
 *  - Maintains a rolling history of the last N snapshots per document
 *    (separate from the in-memory undo stack — useful as crash recovery).
 *  - Autosaves every 5s while dirty.
 */

// @ts-ignore — `dexie` declared in package.json deps; not installed in this env.
import Dexie from 'dexie';
import type { Document, ProjectMeta } from '../types.js';
import { documentToJSON, documentFromJSON } from '../serialize.js';
import type { DocumentStore } from '../store.js';

interface ProjectRow {
  id: string;
  meta: ProjectMeta;
  /** Serialized document JSON (handles BigInt / TypedArray). */
  body: string;
  updatedAt: number;
}

interface SnapshotRow {
  id?: number;
  documentId: string;
  body: string;
  createdAt: number;
}

interface S2DDb extends Dexie {
  projects: import('dexie').Table<ProjectRow, string>;
  snapshots: import('dexie').Table<SnapshotRow, number>;
}

export interface IndexedDBPersistenceOptions {
  databaseName?: string;
  /** Max snapshots to retain per document. */
  maxSnapshots?: number;
  /** Autosave interval, ms. */
  autosaveIntervalMs?: number;
  /** Override Dexie constructor — useful for fake-indexeddb in tests. */
  dexieCtor?: typeof Dexie;
}

export class IndexedDBPersistence {
  private readonly db: S2DDb;
  private readonly maxSnapshots: number;
  private readonly autosaveIntervalMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private boundStore: DocumentStore | null = null;

  constructor(options: IndexedDBPersistenceOptions = {}) {
    const DexieCtor = (options.dexieCtor ?? Dexie) as typeof Dexie;
    const db = new DexieCtor(options.databaseName ?? 's2d-projects') as S2DDb;
    db.version(1).stores({
      projects: 'id, updatedAt',
      snapshots: '++id, documentId, createdAt',
    });
    this.db = db;
    this.maxSnapshots = options.maxSnapshots ?? 20;
    this.autosaveIntervalMs = options.autosaveIntervalMs ?? 5000;
  }

  /** Save a document immediately and append a snapshot. */
  async save(documentId: string, doc: Document): Promise<void> {
    const body = documentToJSON(doc);
    const now = Date.now();
    await this.db.transaction('rw', this.db.projects, this.db.snapshots, async () => {
      await this.db.projects.put({
        id: documentId,
        meta: { ...doc.meta, id: documentId, updatedAt: now },
        body,
        updatedAt: now,
      });
      await this.db.snapshots.add({ documentId, body, createdAt: now });
      // Trim history.
      const all = await this.db.snapshots
        .where('documentId')
        .equals(documentId)
        .sortBy('createdAt');
      const excess = all.length - this.maxSnapshots;
      if (excess > 0) {
        const toDelete = all
          .slice(0, excess)
          .map((s) => s.id)
          .filter((id): id is number => typeof id === 'number');
        await this.db.snapshots.bulkDelete(toDelete);
      }
    });
  }

  /** Load the current saved version of a document. */
  async load(documentId: string): Promise<Document> {
    const row = await this.db.projects.get(documentId);
    if (!row) {
      throw new Error(`Document not found: ${documentId}`);
    }
    return documentFromJSON(row.body);
  }

  /** List project metadata for every stored document (newest first). */
  async list(): Promise<ProjectMeta[]> {
    const rows = await this.db.projects.orderBy('updatedAt').reverse().toArray();
    return rows.map((r) => r.meta);
  }

  /** Delete a project and its snapshot history. */
  async remove(documentId: string): Promise<void> {
    await this.db.transaction('rw', this.db.projects, this.db.snapshots, async () => {
      await this.db.projects.delete(documentId);
      await this.db.snapshots.where('documentId').equals(documentId).delete();
    });
  }

  /** List snapshot timestamps for a document (oldest first). */
  async listSnapshots(documentId: string): Promise<number[]> {
    const rows = await this.db.snapshots
      .where('documentId')
      .equals(documentId)
      .sortBy('createdAt');
    return rows.map((r) => r.createdAt);
  }

  /** Restore a snapshot. */
  async loadSnapshot(documentId: string, createdAt: number): Promise<Document> {
    const row = await this.db.snapshots
      .where('[documentId+createdAt]' as never)
      .equals([documentId, createdAt] as never)
      .first()
      .catch(() => null);
    const matched =
      row ??
      (await this.db.snapshots
        .where('documentId')
        .equals(documentId)
        .and((s: SnapshotRow) => s.createdAt === createdAt)
        .first());
    if (!matched) {
      throw new Error(`Snapshot not found for ${documentId} @ ${createdAt}`);
    }
    return documentFromJSON(matched.body);
  }

  /**
   * Begin autosaving. Subscribes to the store; every `autosaveIntervalMs`
   * we check the dirty flag and save+markClean if needed.
   */
  bind(store: DocumentStore, documentId?: string): () => void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.boundStore = store;
    const idForSave = () => documentId ?? store.getState().id;
    this.timer = setInterval(() => {
      if (!this.boundStore) return;
      if (!this.boundStore.isDirty()) return;
      const doc = this.boundStore.getState();
      this.save(idForSave(), doc)
        .then(() => this.boundStore?.markClean())
        .catch((err) => {
          // eslint-disable-next-line no-console
          console.error('[IndexedDBPersistence] autosave failed:', err);
        });
    }, this.autosaveIntervalMs);
    return () => this.unbind();
  }

  unbind(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.boundStore = null;
  }

  /** Close the underlying Dexie connection. */
  async close(): Promise<void> {
    this.unbind();
    await this.db.close();
  }
}
