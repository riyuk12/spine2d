/**
 * Blender-style keyframe insertion.
 *
 * Given the current playhead + selection, write a keyframe at the playhead
 * time for every animated property of every "in scope" bone, into the active
 * Action of the bone's owning collection.
 *
 * Scopes:
 *   - 'bone'             → only the primary selected bone
 *   - 'bone+descendants' → primary bone + all bones whose parent chain
 *                          includes it (BFS over the skeleton)
 *   - 'collection'       → all bones whose `collectionId === activeCollectionId`
 *
 * If the target collection has no `activeAnimationId`, a fresh AnimationDoc
 * is created and bound as the collection's active animation before any
 * keyframes are written.
 *
 * Existing keyframes within TIME_EPSILON of the playhead are overwritten via
 * `setKeyframeValue` instead of being duplicated — same idempotency rule the
 * viewport's auto-key tool uses.
 */

import {
  addAnimation,
  addKeyframe,
  defineCommand,
  newId,
  setActiveAnimationForCollection,
  setKeyframeValue,
} from '@s2d/document';
import type {
  AnimationDoc,
  BoneDoc,
  Document,
  DocumentStore,
  Id,
  KeyframeDoc,
  SelectionStore,
  TrackDoc,
  TrackTarget,
} from '@s2d/document';

const TIME_EPSILON = 0.001; // seconds

// ---------------------------------------------------------------------------
// Local track-creation command (mirrors viewport/src/tools/auto-key.ts)
// ---------------------------------------------------------------------------

interface AddTrackPayload {
  animationId: Id;
  trackId: Id;
  target: TrackTarget;
}

const addTrack = defineCommand<AddTrackPayload>({
  type: 'track/add',
  apply(draft, payload) {
    const anim = draft.animations[payload.animationId];
    if (!anim) return;
    const track: TrackDoc = {
      id: payload.trackId,
      target: payload.target,
      keyframeIds: [],
    };
    anim.tracks[payload.trackId] = track;
  },
});

function sameTarget(a: TrackTarget, b: TrackTarget): boolean {
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'bone':
      return b.kind === 'bone' && a.boneId === b.boneId && a.property === b.property;
    case 'slot-color':
      return b.kind === 'slot-color' && a.slotId === b.slotId;
    case 'slot-attachment':
      return b.kind === 'slot-attachment' && a.slotId === b.slotId;
    case 'draw-order':
      return b.kind === 'draw-order';
    case 'deform':
      return (
        b.kind === 'deform' &&
        a.meshId === b.meshId &&
        a.vertexIndex === b.vertexIndex &&
        a.axis === b.axis
      );
    case 'event':
      return b.kind === 'event' && a.name === b.name;
  }
}

function findTrack(anim: AnimationDoc, target: TrackTarget): TrackDoc | null {
  for (const t of Object.values(anim.tracks)) {
    if (sameTarget(t.target, target)) return t;
  }
  return null;
}

function findKeyframeAtTime(
  anim: AnimationDoc,
  track: TrackDoc,
  time: number,
): KeyframeDoc | null {
  for (const kfId of track.keyframeIds) {
    const kf = anim.keyframes[kfId];
    if (kf && Math.abs(kf.time - time) < TIME_EPSILON) return kf;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Scope resolution
// ---------------------------------------------------------------------------

export type InsertScope = 'bone' | 'bone+descendants' | 'collection';

export interface InsertOptions {
  store: DocumentStore;
  selection: SelectionStore;
  playheadTime: number;
  activeCollectionId: Id | null;
  scope: InsertScope;
}

export interface InsertResult {
  keyframesWritten: number;
}

function getPrimaryBoneId(selection: SelectionStore): Id | null {
  const snap = selection.getState();
  if (snap.primary && snap.primary.kind === 'bone') return snap.primary.id;
  return null;
}

function collectDescendants(doc: Document, rootBoneId: Id): Id[] {
  const result: Id[] = [rootBoneId];
  // BFS
  let head = 0;
  while (head < result.length) {
    const cur = result[head++];
    for (const [bid, b] of Object.entries(doc.skeleton.bones)) {
      if (b.parentId === cur && !result.includes(bid)) {
        result.push(bid);
      }
    }
  }
  return result;
}

function bonesInCollection(doc: Document, collectionId: Id): Id[] {
  const out: Id[] = [];
  for (const [bid, b] of Object.entries(doc.skeleton.bones)) {
    if (b.collectionId === collectionId) out.push(bid);
  }
  return out;
}

function resolveBones(
  doc: Document,
  selection: SelectionStore,
  activeCollectionId: Id | null,
  scope: InsertScope,
): Id[] {
  switch (scope) {
    case 'bone': {
      const id = getPrimaryBoneId(selection);
      if (id && doc.skeleton.bones[id]) return [id];
      return [];
    }
    case 'bone+descendants': {
      const id = getPrimaryBoneId(selection);
      if (id && doc.skeleton.bones[id]) return collectDescendants(doc, id);
      return [];
    }
    case 'collection': {
      if (!activeCollectionId || !doc.collections[activeCollectionId]) return [];
      return bonesInCollection(doc, activeCollectionId);
    }
  }
}

// ---------------------------------------------------------------------------
// Animation auto-create for a collection
// ---------------------------------------------------------------------------

function ensureActiveAnimationForCollection(
  store: DocumentStore,
  collectionId: Id,
): Id | null {
  const doc = store.getState();
  const collection = doc.collections[collectionId];
  if (!collection) return null;
  if (collection.activeAnimationId && doc.animations[collection.activeAnimationId]) {
    return collection.activeAnimationId;
  }
  const animationId = newId();
  store.dispatch(
    addAnimation({
      id: animationId,
      name: 'Animation 1',
      duration: 2,
      collectionId,
    }),
  );
  store.dispatch(setActiveAnimationForCollection({ id: collectionId, animationId }));
  return animationId;
}

// ---------------------------------------------------------------------------
// Per-bone properties to keyframe
// ---------------------------------------------------------------------------

/** Properties keyframed by a "Key" insert. Mirrors Blender's "Location, Rotation, Scale" set. */
const BONE_PROPERTIES = ['translateX', 'translateY', 'rotate', 'scaleX', 'scaleY'] as const;

function valueForProperty(bone: BoneDoc, prop: (typeof BONE_PROPERTIES)[number]): number {
  switch (prop) {
    case 'translateX':
      return bone.bind.position[0];
    case 'translateY':
      return bone.bind.position[1];
    case 'rotate':
      return bone.bind.rotation;
    case 'scaleX':
      return bone.bind.scale[0];
    case 'scaleY':
      return bone.bind.scale[1];
  }
}

// ---------------------------------------------------------------------------
// Per-bone write (overwrite-at-time or append)
// ---------------------------------------------------------------------------

function writeKeyframeForBone(
  store: DocumentStore,
  animationId: Id,
  bone: BoneDoc,
  playheadTime: number,
): number {
  let written = 0;
  for (const prop of BONE_PROPERTIES) {
    const target: TrackTarget = { kind: 'bone', boneId: bone.id, property: prop };
    const value = valueForProperty(bone, prop);

    // Re-read state each iteration since track/keyframe creation mutates it.
    let anim = store.getState().animations[animationId];
    if (!anim) continue;

    let track = findTrack(anim, target);
    if (!track) {
      const trackId = newId();
      store.dispatch(addTrack({ animationId, trackId, target }));
      anim = store.getState().animations[animationId];
      if (!anim) continue;
      track = anim.tracks[trackId] ?? null;
      if (!track) continue;
    }

    const existing = findKeyframeAtTime(anim, track, playheadTime);
    if (existing) {
      store.dispatch(
        setKeyframeValue({
          animationId,
          keyframeId: existing.id,
          value,
        }),
      );
    } else {
      store.dispatch(
        addKeyframe({
          animationId,
          trackId: track.id,
          keyframe: {
            time: playheadTime,
            value,
            interpolation: 'linear',
          },
        }),
      );
    }
    written++;
  }
  return written;
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

export function insertKeyframes(opts: InsertOptions): InsertResult {
  const { store, selection, playheadTime, activeCollectionId, scope } = opts;
  const doc = store.getState();
  const boneIds = resolveBones(doc, selection, activeCollectionId, scope);
  if (boneIds.length === 0) return { keyframesWritten: 0 };

  // Group bones by their owning collection so each gets the right active animation.
  const byCollection = new Map<Id, Id[]>();
  for (const bid of boneIds) {
    const bone = doc.skeleton.bones[bid];
    if (!bone) continue;
    const list = byCollection.get(bone.collectionId) ?? [];
    list.push(bid);
    byCollection.set(bone.collectionId, list);
  }

  let totalWritten = 0;
  // Track which animation each batch was written to (for diagnostics).
  const animSummary: Array<{ animationId: Id; bones: number; props: number }> = [];

  for (const [collectionId, ids] of byCollection) {
    const animationId = ensureActiveAnimationForCollection(store, collectionId);
    if (!animationId) continue;
    let perAnim = 0;
    for (const bid of ids) {
      const bone = store.getState().skeleton.bones[bid];
      if (!bone) continue;
      perAnim += writeKeyframeForBone(store, animationId, bone, playheadTime);
    }
    totalWritten += perAnim;
    animSummary.push({ animationId, bones: ids.length, props: perAnim });
  }

  // Structured diagnostic log (DEV only).
  if (typeof import.meta !== 'undefined' && (import.meta as { env?: { DEV?: boolean } }).env?.DEV) {
    for (const s of animSummary) {
      // eslint-disable-next-line no-console
      console.info(
        `[keyframe] inserted scope=${scope} bones=${s.bones} props=${s.props} anim=${s.animationId} time=${playheadTime}`,
      );
    }
  }

  return { keyframesWritten: totalWritten };
}
