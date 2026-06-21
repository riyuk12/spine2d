/**
 * autoRemeshHook — subscribe to the document store and re-run auto-weighting
 * whenever a bone is added/removed/reparented/transformed.
 *
 * Re-meshing (Delaunay over the alpha outline) is too expensive to run on
 * every bone-add, so we *only* re-weight here. The mesh's vertex grid is
 * fixed at import time; bones moving around just redistribute weights.
 *
 * Lifecycle:
 *   1. Editor boots, `installAutoRemeshHook(store)` is wired in `main.tsx`.
 *   2. On every `commit` of a bone-mutating command, find the affected
 *      collection, gather its bones, recompute weights for every mesh
 *      attached via a slot in that collection.
 *   3. Each `setMeshWeights` dispatch passes through the undo stack — so
 *      a single Ctrl-Z reverses both the bone change and the auto-rebind.
 *      (Acceptable: re-weighting on undo is fast, and the user's mental
 *      model is "undo the bone edit reverts the weights too".)
 *
 *   To avoid infinite loops we skip `mesh/setWeights` commands ourselves.
 */

import {
  setMeshWeights,
  type DocumentStore,
  type Id,
  type Unsubscribe,
} from '@s2d/document';
import { autoWeight, type AutoWeightBone } from '../render/autoWeight';
import { invalidateRestPose } from '../render/sceneBuilder';

/**
 * Bone-touching command types that should trigger a re-weight.
 *
 * IMPORTANT: `bone/transform` is NOT in this list. Pose drags from the
 * IK/Pose tools fire `bone/transform` constantly; re-weighting and
 * (worse) invalidating the rest pose on every pose change means the
 * skin matrix ends up `world × inverse(world) = identity` forever and
 * the mesh never deforms. Rest pose must be captured once at bind and
 * stay fixed across pose edits.
 */
const REWEIGHT_TRIGGERS = new Set<string>([
  'bone/add',
  'bone/remove',
  'bone/reparent',
]);

/**
 * Install the hook on a store. Returns an unsubscribe so tests / hot-reload
 * paths can detach cleanly.
 */
export function installAutoRemeshHook(store: DocumentStore): Unsubscribe {
  return store.subscribe((_doc, event) => {
    if (event.kind !== 'commit' && event.kind !== 'undo' && event.kind !== 'redo') {
      return;
    }
    const cmdType = event.command.type;
    if (!REWEIGHT_TRIGGERS.has(cmdType)) return;
    // The bone graph changed; the cached rest pose is now stale. The scene
    // builder will recapture on the next frame.
    invalidateRestPose();
    // The command we just committed mutated the bone graph. Walk the
    // affected collections and reweight every mesh inside each.
    reweightAffectedCollections(store, event.command, event.prev, event.next);
  });
}

interface BoneAddPayload {
  collectionId?: Id;
  parentId: Id | null;
  id?: Id;
}
interface BoneRefPayload {
  id: Id;
}

/**
 * Determine which collection(s) a bone-command touched.
 *
 * `bone/add` may supply `collectionId` outright, or inherit from its parent.
 * For mutate/remove/reparent we look up the bone in the *previous* doc.
 */
function affectedCollectionIds(
  cmdType: string,
  payload: unknown,
  prev: { skeleton: { bones: Record<Id, { collectionId: Id }> } },
  next: { skeleton: { bones: Record<Id, { collectionId: Id }> } },
): Id[] {
  const ids = new Set<Id>();

  if (cmdType === 'bone/add') {
    const p = payload as BoneAddPayload;
    if (p.collectionId) ids.add(p.collectionId);
    // The bone is now in `next`; look it up by ID if it was minted.
    if (p.id) {
      const b = next.skeleton.bones[p.id];
      if (b) ids.add(b.collectionId);
    }
    // Fallback: bones whose parent was specified inherit from the parent.
    if (p.parentId) {
      const parent = next.skeleton.bones[p.parentId];
      if (parent) ids.add(parent.collectionId);
    }
    // Last-ditch fallback: if `id` wasn't supplied we have to scan for the
    // newly-added bone in `next \ prev`.
    if (ids.size === 0) {
      for (const [bid, b] of Object.entries(next.skeleton.bones)) {
        if (!prev.skeleton.bones[bid]) ids.add(b.collectionId);
      }
    }
  } else if (cmdType === 'bone/remove') {
    const p = payload as BoneRefPayload;
    const b = prev.skeleton.bones[p.id];
    if (b) ids.add(b.collectionId);
  } else if (cmdType === 'bone/reparent' || cmdType === 'bone/transform') {
    const p = payload as BoneRefPayload;
    const b = next.skeleton.bones[p.id] ?? prev.skeleton.bones[p.id];
    if (b) ids.add(b.collectionId);
  }
  return Array.from(ids);
}

/**
 * For each affected collection: build the bone list, recompute weights for
 * every mesh that has a slot in that collection, and dispatch `setMeshWeights`.
 */
function reweightAffectedCollections(
  store: DocumentStore,
  command: { type: string; payload: unknown },
  prev: ReturnType<DocumentStore['getState']>,
  next: ReturnType<DocumentStore['getState']>,
): void {
  const collectionIds = affectedCollectionIds(command.type, command.payload, prev, next);
  if (collectionIds.length === 0) return;

  const doc = store.getState();
  for (const cid of collectionIds) {
    const collection = doc.collections[cid];
    if (!collection) continue;

    // Gather all bones in this collection (root list contains roots only —
    // we want every bone whose `collectionId === cid`, including descendants).
    const bones: AutoWeightBone[] = [];
    for (const b of Object.values(doc.skeleton.bones)) {
      if (b.collectionId !== cid) continue;
      bones.push({
        id: b.id,
        parentId: b.parentId,
        position: b.bind.position,
        rotation: b.bind.rotation,
        scale: b.bind.scale,
        length: b.length,
      });
    }
    if (bones.length === 0) continue;

    // Walk every mesh attached via a slot in this collection.
    const meshIds = new Set<Id>();
    for (const sid of collection.slotIds) {
      const slot = doc.slots[sid];
      if (!slot) continue;
      if (slot.attachmentId) meshIds.add(slot.attachmentId);
      for (const aid of slot.attachmentIds) meshIds.add(aid);
    }

    for (const mid of meshIds) {
      const mesh = doc.meshes[mid];
      if (!mesh) continue;
      if (mesh.vertices.length === 0 || mesh.indices.length === 0) continue;
      const weights = autoWeight(
        { vertices: mesh.vertices, indices: mesh.indices },
        bones,
        {
          meshId: mesh.id,
          // Tighter heat-diffusion sigma than the package default (0.25):
          // 0.12 keeps each bone's Gaussian falloff to roughly an eighth
          // of the mesh AABB diagonal, so a chain of two bones inside a
          // body-part cutout produces *local* influence zones instead of
          // both bones dragging the entire cutout. The user-visible
          // symptom we're addressing: "the shape deforms out of bounds"
          // when a second bone is added or moved.
          falloff: 0.12,
        },
      );
      store.dispatch(setMeshWeights({ id: mesh.id, weights }));
    }
  }
}
