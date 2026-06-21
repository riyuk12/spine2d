/**
 * Schema migrations.
 *
 * The document's `version` field allows us to evolve the schema while
 * still loading older project files. Each migration is registered for a
 * `fromVersion -> toVersion` step; `migrate()` chains them together.
 */

import { newId } from './ids.js';
import { DOCUMENT_SCHEMA_VERSION } from './types.js';
import type {
  AnimationDoc,
  BoneDoc,
  CollectionDoc,
  Document,
  Id,
  MeshDoc,
  SlotDoc,
} from './types.js';

export type MigrationFn = (doc: Document) => Document;

interface MigrationEntry {
  from: number;
  to: number;
  fn: MigrationFn;
}

const REGISTRY: MigrationEntry[] = [];

/** Register a migration. Later registrations win on conflict. */
export function registerMigration(
  fromVersion: number,
  toVersion: number,
  transformer: MigrationFn,
): void {
  if (toVersion <= fromVersion) {
    throw new Error(
      `Migration must increase version (${fromVersion} -> ${toVersion}).`,
    );
  }
  // Replace if a same-step entry already exists.
  const idx = REGISTRY.findIndex((m) => m.from === fromVersion && m.to === toVersion);
  if (idx !== -1) REGISTRY.splice(idx, 1);
  REGISTRY.push({ from: fromVersion, to: toVersion, fn: transformer });
}

/** Clear all registrations — useful for tests. */
export function _resetMigrations(): void {
  REGISTRY.length = 0;
  // Re-register built-ins.
  registerBuiltInMigrations();
}

/**
 * Migrate a document from its current version up to `target` (defaults to
 * the current `DOCUMENT_SCHEMA_VERSION`). Throws if a step is missing.
 */
export function migrate(doc: Document, target: number = DOCUMENT_SCHEMA_VERSION): Document {
  let current = doc;
  while (current.version < target) {
    const step = REGISTRY.find((m) => m.from === current.version);
    if (!step) {
      throw new Error(
        `No migration registered from version ${current.version}. Cannot reach ${target}.`,
      );
    }
    const next = step.fn(current);
    if (next.version !== step.to) {
      // Force the version forward so authors don't have to remember.
      current = { ...next, version: step.to };
    } else {
      current = next;
    }
  }
  return current;
}

/** Read-only inspection of registered migrations. */
export function listMigrations(): ReadonlyArray<MigrationEntry> {
  return REGISTRY.slice();
}

// ---------------------------------------------------------------------------
// Built-in migrations
// ---------------------------------------------------------------------------

function registerBuiltInMigrations(): void {
  // v1 -> v2: introduce first-class Collections.
  //
  // Pre-collections, every document had a single implicit grouping. We
  // wrap the existing skeleton/slots/meshes/animations in one "Default"
  // collection and tag each entity with its `collectionId`. Animations
  // get re-scoped to that default collection; legacy callers that want a
  // global animation can still set `collectionId: null` after the fact.
  registerMigration(1, 2, (doc) => {
    // The on-disk shape pre-v2 lacked `collections` / `collectionOrder`
    // and bones/slots/meshes/animations had no `collectionId`. Read it
    // through an `any`-shaped lens since the runtime type no longer
    // matches.
    const legacy = doc as unknown as Omit<
      Document,
      'collections' | 'collectionOrder'
    > & {
      collections?: Record<Id, CollectionDoc>;
      collectionOrder?: Id[];
    };

    const defaultId = newId();

    // Re-tag every bone, gather root bone IDs for the collection.
    const newBones: Record<Id, BoneDoc> = {};
    const rootBoneIds: Id[] = [];
    for (const [bid, bone] of Object.entries(legacy.skeleton.bones)) {
      const tagged: BoneDoc = { ...(bone as BoneDoc), collectionId: defaultId };
      newBones[bid] = tagged;
      if (tagged.parentId === null) rootBoneIds.push(bid);
    }
    // Preserve original skeleton.rootBoneIds order if available.
    const orderedRootBoneIds = legacy.skeleton.rootBoneIds.filter((id) => rootBoneIds.includes(id));
    for (const id of rootBoneIds) {
      if (!orderedRootBoneIds.includes(id)) orderedRootBoneIds.push(id);
    }

    // Re-tag every slot, gather slotIds in slotOrder (preserve draw order).
    const newSlots: Record<Id, SlotDoc> = {};
    for (const [sid, slot] of Object.entries(legacy.slots)) {
      newSlots[sid] = { ...(slot as SlotDoc), collectionId: defaultId };
    }
    const collectionSlotIds = legacy.slotOrder.filter((id) => newSlots[id]);
    // Catch any slots that aren't in slotOrder (defensive).
    for (const sid of Object.keys(newSlots)) {
      if (!collectionSlotIds.includes(sid)) collectionSlotIds.push(sid);
    }

    // Re-tag every mesh.
    const newMeshes: Record<Id, MeshDoc> = {};
    for (const [mid, mesh] of Object.entries(legacy.meshes)) {
      newMeshes[mid] = { ...(mesh as MeshDoc), collectionId: defaultId };
    }

    // Re-scope every animation to the default collection.
    const newAnimations: Record<Id, AnimationDoc> = {};
    for (const [aid, anim] of Object.entries(legacy.animations)) {
      newAnimations[aid] = { ...(anim as AnimationDoc), collectionId: defaultId };
    }

    const defaultCollection: CollectionDoc = {
      id: defaultId,
      name: 'Default',
      origin: { x: 0, y: 0 },
      rootBoneIds: orderedRootBoneIds,
      slotIds: collectionSlotIds,
      activeAnimationId: null,
      visible: true,
      locked: false,
    };

    const migrated: Document = {
      id: legacy.id,
      version: 2,
      meta: legacy.meta,
      assets: legacy.assets,
      skeleton: { rootBoneIds: orderedRootBoneIds, bones: newBones },
      meshes: newMeshes,
      slots: newSlots,
      slotOrder: legacy.slotOrder.slice(),
      animations: newAnimations,
      collections: { [defaultId]: defaultCollection },
      collectionOrder: [defaultId],
      stateMachine: legacy.stateMachine,
    };
    return migrated;
  });
}

registerBuiltInMigrations();
