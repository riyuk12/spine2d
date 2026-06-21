/**
 * Bone commands.
 */

import { defineCommand } from '../command.js';
import { newId } from '../ids.js';
import type { BoneDoc, CollectionDoc, Document, Id, Transform } from '../types.js';

const IDENTITY_TRANSFORM: Transform = {
  position: [0, 0],
  rotation: 0,
  scale: [1, 1],
  shear: [0, 0],
};

/**
 * Resolve a collectionId for a legacy caller that didn't supply one:
 *   - prefer the first existing collection in collectionOrder
 *   - if none exist, mint a default collection in place and use that
 */
function resolveCollectionId(draft: Document, supplied: Id | undefined): Id {
  if (supplied && draft.collections[supplied]) return supplied;
  const first = draft.collectionOrder[0];
  if (first !== undefined && draft.collections[first]) return first;
  const id = newId();
  const collection: CollectionDoc = {
    id,
    name: 'Default',
    origin: { x: 0, y: 0 },
    rootBoneIds: [],
    slotIds: [],
    activeAnimationId: null,
    visible: true,
    locked: false,
  };
  draft.collections[id] = collection;
  draft.collectionOrder.push(id);
  return id;
}

export interface AddBonePayload {
  id?: Id;
  name: string;
  parentId: Id | null;
  /** Collection this bone belongs to. Falls back to the first collection if omitted. */
  collectionId?: Id;
  bind?: Partial<Transform>;
  length?: number;
}

export const addBone = defineCommand<AddBonePayload>({
  type: 'bone/add',
  apply(draft, payload) {
    const id = payload.id ?? newId();
    const collectionId = resolveCollectionId(draft, payload.collectionId);
    const bone: BoneDoc = {
      id,
      name: payload.name,
      parentId: payload.parentId,
      collectionId,
      bind: { ...IDENTITY_TRANSFORM, ...payload.bind },
      length: payload.length ?? 0,
      inheritRotation: true,
      inheritScale: true,
    };
    draft.skeleton.bones[id] = bone;
    if (payload.parentId === null) {
      draft.skeleton.rootBoneIds.push(id);
      const collection = draft.collections[collectionId];
      if (collection && !collection.rootBoneIds.includes(id)) {
        collection.rootBoneIds.push(id);
      }
    }
  },
});

export interface RemoveBonePayload {
  id: Id;
}

export const removeBone = defineCommand<RemoveBonePayload>({
  type: 'bone/remove',
  apply(draft, payload) {
    const bone = draft.skeleton.bones[payload.id];
    if (!bone) return;
    // Recursively orphan or remove children — we choose remove for safety.
    const toRemove: Id[] = [payload.id];
    for (let i = 0; i < toRemove.length; i++) {
      const cur = toRemove[i];
      if (cur === undefined) continue;
      for (const [bid, b] of Object.entries(draft.skeleton.bones)) {
        if (b.parentId === cur) toRemove.push(bid);
      }
    }
    for (const bid of toRemove) {
      const b = draft.skeleton.bones[bid];
      delete draft.skeleton.bones[bid];
      const idx = draft.skeleton.rootBoneIds.indexOf(bid);
      if (idx !== -1) draft.skeleton.rootBoneIds.splice(idx, 1);
      // Also splice from owning collection's rootBoneIds, if any.
      if (b) {
        const collection = draft.collections[b.collectionId];
        if (collection) {
          const ci = collection.rootBoneIds.indexOf(bid);
          if (ci !== -1) collection.rootBoneIds.splice(ci, 1);
        }
      }
    }
  },
});

export interface SetBoneTransformPayload {
  id: Id;
  bind: Partial<Transform>;
}

export const setBoneTransform = defineCommand<SetBoneTransformPayload>({
  type: 'bone/transform',
  coalesceKey: (p) => `bone/transform:${p.id}`,
  apply(draft, payload) {
    const bone = draft.skeleton.bones[payload.id];
    if (!bone) return;
    bone.bind = { ...bone.bind, ...payload.bind };
  },
});

export interface ReparentBonePayload {
  id: Id;
  newParentId: Id | null;
}

export const reparentBone = defineCommand<ReparentBonePayload>({
  type: 'bone/reparent',
  apply(draft, payload) {
    const bone = draft.skeleton.bones[payload.id];
    if (!bone) return;
    // Guard against cycles: refuse if newParent is descendant of bone.
    if (payload.newParentId !== null) {
      let cursor: Id | null = payload.newParentId;
      while (cursor !== null) {
        if (cursor === payload.id) return; // would create cycle
        const parent: BoneDoc | undefined = draft.skeleton.bones[cursor];
        cursor = parent?.parentId ?? null;
      }
    }
    const wasRoot = bone.parentId === null;
    const willBeRoot = payload.newParentId === null;
    bone.parentId = payload.newParentId;
    const collection = draft.collections[bone.collectionId];
    if (wasRoot && !willBeRoot) {
      const idx = draft.skeleton.rootBoneIds.indexOf(payload.id);
      if (idx !== -1) draft.skeleton.rootBoneIds.splice(idx, 1);
      if (collection) {
        const ci = collection.rootBoneIds.indexOf(payload.id);
        if (ci !== -1) collection.rootBoneIds.splice(ci, 1);
      }
    } else if (!wasRoot && willBeRoot) {
      draft.skeleton.rootBoneIds.push(payload.id);
      if (collection && !collection.rootBoneIds.includes(payload.id)) {
        collection.rootBoneIds.push(payload.id);
      }
    }
  },
});
