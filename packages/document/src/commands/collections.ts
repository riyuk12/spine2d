/**
 * Collection commands.
 *
 * Collections are Blender-style data-blocks. Each collection groups:
 *   - a skeleton (root bones + their descendants)
 *   - slots (and the meshes they reference as attachments)
 *   - an active Action (AnimationDoc) holding the collection's keyframes
 *
 * The collection's `origin` is a world-space offset. All children render
 * relative to that origin, so translating the collection in world space
 * does NOT touch any keyframed value — the animation curves are stored
 * in collection-local space.
 */

import { defineCommand } from '../command.js';
import { newId } from '../ids.js';
import type { CollectionDoc, Id } from '../types.js';

// ---------------------------------------------------------------------------
// addCollection
// ---------------------------------------------------------------------------

export interface AddCollectionPayload {
  id?: Id;
  name: string;
  origin?: { x: number; y: number };
}

export const addCollection = defineCommand<AddCollectionPayload>({
  type: 'collection/add',
  apply(draft, payload) {
    const id = payload.id ?? newId();
    const collection: CollectionDoc = {
      id,
      name: payload.name,
      origin: payload.origin ? { x: payload.origin.x, y: payload.origin.y } : { x: 0, y: 0 },
      rootBoneIds: [],
      slotIds: [],
      activeAnimationId: null,
      visible: true,
      locked: false,
    };
    draft.collections[id] = collection;
    draft.collectionOrder.push(id);
  },
});

// ---------------------------------------------------------------------------
// removeCollection — cascades to bones/slots/meshes/animations + keyframes
// ---------------------------------------------------------------------------

export interface RemoveCollectionPayload {
  id: Id;
}

export const removeCollection = defineCommand<RemoveCollectionPayload>({
  type: 'collection/remove',
  apply(draft, payload) {
    const collection = draft.collections[payload.id];
    if (!collection) return;

    // 1. Remove all bones in this collection (and any skeleton root entries).
    const boneIdsToDelete: Id[] = [];
    for (const [bid, bone] of Object.entries(draft.skeleton.bones)) {
      if (bone.collectionId === payload.id) boneIdsToDelete.push(bid);
    }
    for (const bid of boneIdsToDelete) {
      delete draft.skeleton.bones[bid];
      const idx = draft.skeleton.rootBoneIds.indexOf(bid);
      if (idx !== -1) draft.skeleton.rootBoneIds.splice(idx, 1);
    }

    // 2. Remove all slots in this collection + their entries in slotOrder.
    const slotIdsToDelete: Id[] = [];
    for (const [sid, slot] of Object.entries(draft.slots)) {
      if (slot.collectionId === payload.id) slotIdsToDelete.push(sid);
    }
    for (const sid of slotIdsToDelete) {
      delete draft.slots[sid];
      const idx = draft.slotOrder.indexOf(sid);
      if (idx !== -1) draft.slotOrder.splice(idx, 1);
    }

    // 3. Remove all meshes in this collection.
    const meshIdsToDelete: Id[] = [];
    for (const [mid, mesh] of Object.entries(draft.meshes)) {
      if (mesh.collectionId === payload.id) meshIdsToDelete.push(mid);
    }
    for (const mid of meshIdsToDelete) {
      delete draft.meshes[mid];
    }

    // 4. Remove all animations scoped to this collection (their tracks +
    //    keyframes go with them, since AnimationDoc owns them).
    const animIdsToDelete: Id[] = [];
    for (const [aid, anim] of Object.entries(draft.animations)) {
      if (anim.collectionId === payload.id) animIdsToDelete.push(aid);
    }
    for (const aid of animIdsToDelete) {
      delete draft.animations[aid];
    }

    // 5. Finally, drop the collection record + ordering entry.
    delete draft.collections[payload.id];
    const orderIdx = draft.collectionOrder.indexOf(payload.id);
    if (orderIdx !== -1) draft.collectionOrder.splice(orderIdx, 1);
  },
});

// ---------------------------------------------------------------------------
// renameCollection
// ---------------------------------------------------------------------------

export interface RenameCollectionPayload {
  id: Id;
  name: string;
}

export const renameCollection = defineCommand<RenameCollectionPayload>({
  type: 'collection/rename',
  apply(draft, payload) {
    const c = draft.collections[payload.id];
    if (!c) return;
    c.name = payload.name;
  },
});

// ---------------------------------------------------------------------------
// setCollectionOrigin — coalesced for drag-handling
// ---------------------------------------------------------------------------

export interface SetCollectionOriginPayload {
  id: Id;
  x: number;
  y: number;
}

export const setCollectionOrigin = defineCommand<SetCollectionOriginPayload>({
  type: 'collection/setOrigin',
  coalesceKey: (p) => `collection/origin:${p.id}`,
  apply(draft, payload) {
    const c = draft.collections[payload.id];
    if (!c) return;
    c.origin = { x: payload.x, y: payload.y };
  },
});

// ---------------------------------------------------------------------------
// setCollectionVisible / setCollectionLocked
// ---------------------------------------------------------------------------

export interface SetCollectionVisiblePayload {
  id: Id;
  visible: boolean;
}

export const setCollectionVisible = defineCommand<SetCollectionVisiblePayload>({
  type: 'collection/setVisible',
  apply(draft, payload) {
    const c = draft.collections[payload.id];
    if (!c) return;
    c.visible = payload.visible;
  },
});

export interface SetCollectionLockedPayload {
  id: Id;
  locked: boolean;
}

export const setCollectionLocked = defineCommand<SetCollectionLockedPayload>({
  type: 'collection/setLocked',
  apply(draft, payload) {
    const c = draft.collections[payload.id];
    if (!c) return;
    c.locked = payload.locked;
  },
});

// ---------------------------------------------------------------------------
// setActiveAnimationForCollection
// ---------------------------------------------------------------------------

export interface SetActiveAnimationForCollectionPayload {
  id: Id;
  animationId: Id | null;
}

export const setActiveAnimationForCollection = defineCommand<SetActiveAnimationForCollectionPayload>({
  type: 'collection/setActiveAnimation',
  apply(draft, payload) {
    const c = draft.collections[payload.id];
    if (!c) return;
    c.activeAnimationId = payload.animationId;
  },
});

// ---------------------------------------------------------------------------
// reorderCollections
// ---------------------------------------------------------------------------

export interface ReorderCollectionsPayload {
  /** Full new order. Must contain every existing collection ID exactly once. */
  order: Id[];
}

export const reorderCollections = defineCommand<ReorderCollectionsPayload>({
  type: 'collection/reorder',
  apply(draft, payload) {
    if (payload.order.length !== draft.collectionOrder.length) return;
    const set = new Set(draft.collectionOrder);
    for (const id of payload.order) {
      if (!set.has(id)) return;
    }
    draft.collectionOrder = payload.order.slice();
  },
});

// ---------------------------------------------------------------------------
// addBoneToCollection / removeBoneFromCollection
//
// These are explicit ops for moving a bone between collections. `addBone`
// already sets `bone.collectionId` at create time; these helpers exist for
// reparenting flows.
// ---------------------------------------------------------------------------

export interface AddBoneToCollectionPayload {
  collectionId: Id;
  boneId: Id;
}

export const addBoneToCollection = defineCommand<AddBoneToCollectionPayload>({
  type: 'collection/addBone',
  apply(draft, payload) {
    const collection = draft.collections[payload.collectionId];
    if (!collection) return;
    const bone = draft.skeleton.bones[payload.boneId];
    if (!bone) return;

    // If the bone currently lives in another collection, splice it out of
    // that collection's rootBoneIds first.
    if (bone.collectionId !== payload.collectionId) {
      const prev = draft.collections[bone.collectionId];
      if (prev) {
        const i = prev.rootBoneIds.indexOf(payload.boneId);
        if (i !== -1) prev.rootBoneIds.splice(i, 1);
      }
    }
    bone.collectionId = payload.collectionId;
    if (bone.parentId === null && !collection.rootBoneIds.includes(payload.boneId)) {
      collection.rootBoneIds.push(payload.boneId);
    }
  },
});

export interface RemoveBoneFromCollectionPayload {
  collectionId: Id;
  boneId: Id;
}

export const removeBoneFromCollection = defineCommand<RemoveBoneFromCollectionPayload>({
  type: 'collection/removeBone',
  apply(draft, payload) {
    const collection = draft.collections[payload.collectionId];
    if (!collection) return;
    const idx = collection.rootBoneIds.indexOf(payload.boneId);
    if (idx !== -1) collection.rootBoneIds.splice(idx, 1);
  },
});
