import { describe, it, expect, vi } from 'vitest';
import { IndexedDBPersistence } from '../persistence/indexeddb.js';
import { createDocument } from '../document.js';
import { DocumentStore } from '../store.js';

// ---------------------------------------------------------------------------
// In-memory Dexie shim.
//
// We don't run a real IndexedDB in unit tests. Instead, we mimic just enough
// of Dexie's surface (`version`, `transaction`, `table.put/get/...`) that
// the persistence layer is exercised end-to-end.
// ---------------------------------------------------------------------------

class FakeTable<T extends { id?: unknown }> {
  store = new Map<unknown, T>();
  // Auto-increment counter for snapshot table.
  private autoId = 1;
  constructor(private readonly autoInc = false, private readonly pk = 'id') {}

  async put(row: T) {
    const key = (row as Record<string, unknown>)[this.pk];
    this.store.set(key, row);
    return key;
  }

  async add(row: T) {
    let key: unknown;
    if (this.autoInc) {
      key = this.autoId++;
      (row as Record<string, unknown>)[this.pk] = key;
    } else {
      key = (row as Record<string, unknown>)[this.pk];
    }
    this.store.set(key, row);
    return key;
  }

  async get(key: unknown) {
    return this.store.get(key);
  }

  async delete(key: unknown) {
    this.store.delete(key);
  }

  async bulkDelete(keys: unknown[]) {
    for (const k of keys) this.store.delete(k);
  }

  where(field: string) {
    const self = this;
    return {
      equals(value: unknown) {
        const rows = Array.from(self.store.values()).filter(
          (r) => (r as Record<string, unknown>)[field] === value,
        );
        return {
          async sortBy(sortField: string) {
            return rows
              .slice()
              .sort(
                (a, b) =>
                  ((a as Record<string, number>)[sortField] ?? 0) -
                  ((b as Record<string, number>)[sortField] ?? 0),
              );
          },
          async toArray() {
            return rows.slice();
          },
          async delete() {
            for (const r of rows) self.store.delete((r as Record<string, unknown>).id);
          },
          async first() {
            return rows[0];
          },
          and(pred: (row: T) => boolean) {
            const filtered = rows.filter(pred);
            return {
              async first() {
                return filtered[0];
              },
            };
          },
        };
      },
    };
  }

  orderBy(field: string) {
    const self = this;
    return {
      reverse() {
        return {
          async toArray() {
            return Array.from(self.store.values())
              .slice()
              .sort(
                (a, b) =>
                  ((b as Record<string, number>)[field] ?? 0) -
                  ((a as Record<string, number>)[field] ?? 0),
              );
          },
        };
      },
    };
  }
}

class FakeDexie {
  projects = new FakeTable<{ id: string; meta: unknown; body: string; updatedAt: number }>(false, 'id');
  snapshots = new FakeTable<{ id?: number; documentId: string; body: string; createdAt: number }>(true, 'id');
  constructor(_name: string) {}
  version(_v: number) {
    return { stores(_s: Record<string, string>) {} };
  }
  async transaction(_mode: string, _t1: unknown, _t2: unknown, fn: () => Promise<void>) {
    await fn();
  }
  async close() {}
}

describe('IndexedDBPersistence (mocked Dexie)', () => {
  function makePersistence() {
    return new IndexedDBPersistence({
      dexieCtor: FakeDexie as unknown as never,
      autosaveIntervalMs: 50,
      maxSnapshots: 3,
    });
  }

  it('save then load round-trips the document', async () => {
    const p = makePersistence();
    const doc = createDocument({ name: 'proj' });
    await p.save(doc.id, doc);
    const loaded = await p.load(doc.id);
    expect(loaded.id).toBe(doc.id);
    expect(loaded.meta.name).toBe('proj');
  });

  it('list returns saved project metadata', async () => {
    const p = makePersistence();
    const a = createDocument({ name: 'a' });
    const b = createDocument({ name: 'b' });
    await p.save(a.id, a);
    await p.save(b.id, b);
    const list = await p.list();
    expect(list.map((m) => m.name).sort()).toEqual(['a', 'b']);
  });

  it('trims snapshots beyond maxSnapshots', async () => {
    const p = makePersistence();
    const doc = createDocument({ name: 'rolling' });
    for (let i = 0; i < 5; i++) {
      await p.save(doc.id, { ...doc, meta: { ...doc.meta, name: `v${i}`, updatedAt: i } });
    }
    const snaps = await p.listSnapshots(doc.id);
    expect(snaps.length).toBeLessThanOrEqual(3);
  });

  it('autosaves a dirty store', async () => {
    vi.useFakeTimers();
    try {
      const p = makePersistence();
      const store = new DocumentStore(createDocument({ name: 'auto' }));
      const saveSpy = vi.spyOn(p, 'save');
      p.bind(store);
      // Manually mark dirty without dispatching (faster than spinning real commands here).
      // The bound interval should pick this up.
      // @ts-expect-error — touching private flag for the test.
      store.dirty = true;
      await vi.advanceTimersByTimeAsync(75);
      expect(saveSpy).toHaveBeenCalled();
      p.unbind();
    } finally {
      vi.useRealTimers();
    }
  });

  it('remove deletes the project', async () => {
    const p = makePersistence();
    const doc = createDocument();
    await p.save(doc.id, doc);
    await p.remove(doc.id);
    await expect(p.load(doc.id)).rejects.toThrow();
  });
});
