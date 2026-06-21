/**
 * Slot commands.
 */

import { defineCommand } from '../command.js';
import { newId } from '../ids.js';
import type { BlendMode, CollectionDoc, Document, Id, SlotDoc } from '../types.js';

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

export interface AddSlotPayload {
  id?: Id;
  name: string;
  boneId: Id;
  /** Collection this slot belongs to. Falls back to the first collection if omitted. */
  collectionId?: Id;
  attachmentId?: Id | null;
  attachmentIds?: Id[];
  blendMode?: BlendMode;
}

export const addSlot = defineCommand<AddSlotPayload>({
  type: 'slot/add',
  apply(draft, payload) {
    const id = payload.id ?? newId();
    const collectionId = resolveCollectionId(draft, payload.collectionId);
    const slot: SlotDoc = {
      id,
      name: payload.name,
      collectionId,
      boneId: payload.boneId,
      attachmentId: payload.attachmentId ?? null,
      attachmentIds: payload.attachmentIds?.slice() ?? [],
      color: [1, 1, 1, 1],
      blendMode: payload.blendMode ?? 'normal',
      drawOrder: draft.slotOrder.length,
    };
    draft.slots[id] = slot;
    draft.slotOrder.push(id);
    const collection = draft.collections[collectionId];
    if (collection && !collection.slotIds.includes(id)) {
      collection.slotIds.push(id);
    }
  },
});

export interface RemoveSlotPayload {
  id: Id;
}

export const removeSlot = defineCommand<RemoveSlotPayload>({
  type: 'slot/remove',
  apply(draft, payload) {
    const slot = draft.slots[payload.id];
    if (!slot) return;
    delete draft.slots[payload.id];
    const idx = draft.slotOrder.indexOf(payload.id);
    if (idx !== -1) draft.slotOrder.splice(idx, 1);
    const collection = draft.collections[slot.collectionId];
    if (collection) {
      const ci = collection.slotIds.indexOf(payload.id);
      if (ci !== -1) collection.slotIds.splice(ci, 1);
    }
    // Recompute drawOrder for remaining slots so it stays a contiguous index.
    for (let i = 0; i < draft.slotOrder.length; i++) {
      const sid = draft.slotOrder[i];
      if (sid === undefined) continue;
      const s = draft.slots[sid];
      if (s) s.drawOrder = i;
    }
  },
});

export interface SetSlotAttachmentPayload {
  id: Id;
  attachmentId: Id | null;
}

export const setSlotAttachment = defineCommand<SetSlotAttachmentPayload>({
  type: 'slot/setAttachment',
  apply(draft, payload) {
    const slot = draft.slots[payload.id];
    if (!slot) return;
    slot.attachmentId = payload.attachmentId;
  },
});

export interface SetSlotBonePayload {
  id: Id;
  boneId: Id;
}

export const setSlotBone = defineCommand<SetSlotBonePayload>({
  type: 'slot/setBone',
  apply(draft, payload) {
    const slot = draft.slots[payload.id];
    if (!slot) return;
    if (!draft.skeleton.bones[payload.boneId]) return;
    slot.boneId = payload.boneId;
  },
});

export interface SetSlotDrawOrderPayload {
  /** Full new draw order — must contain every existing slot ID exactly once. */
  order: Id[];
}

export const setSlotDrawOrder = defineCommand<SetSlotDrawOrderPayload>({
  type: 'slot/setDrawOrder',
  apply(draft, payload) {
    // Validate: same set of IDs as current slotOrder.
    if (payload.order.length !== draft.slotOrder.length) return;
    const set = new Set(draft.slotOrder);
    for (const id of payload.order) {
      if (!set.has(id)) return;
    }
    draft.slotOrder = payload.order.slice();
    for (let i = 0; i < draft.slotOrder.length; i++) {
      const sid = draft.slotOrder[i];
      if (sid === undefined) continue;
      const slot = draft.slots[sid];
      if (slot) slot.drawOrder = i;
    }
  },
});
