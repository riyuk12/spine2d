/**
 * Auto-key helper — given a property change on an entity, ensures a track
 * exists for that (entity, property) within the active animation and
 * dispatches addKeyframe / setKeyframeValue at the current playhead time.
 *
 * Keyframes within TIME_EPSILON of the playhead are treated as the same
 * keyframe (updated in place via setKeyframeValue) rather than duplicated.
 */

import {
  addKeyframe,
  defineCommand,
  newId,
  setKeyframeValue,
  type AnimationDoc,
  type Document,
  type Id,
  type KeyframeDoc,
  type TrackDoc,
  type TrackTarget,
} from '@s2d/document';
import type { DocumentStore } from '@s2d/document';

const TIME_EPSILON = 0.001; // seconds

interface AddTrackPayload {
  animationId: Id;
  trackId: Id;
  target: TrackTarget;
}

/** Local-to-this-module command to insert a TrackDoc. */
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

function findTrack(anim: AnimationDoc, target: TrackTarget): TrackDoc | null {
  for (const t of Object.values(anim.tracks)) {
    if (sameTarget(t.target, target)) return t;
  }
  return null;
}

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

export interface AutoKeyOptions {
  store: DocumentStore;
  animationId: Id;
  playheadTime: number;
  target: TrackTarget;
  value: number | number[] | string | boolean;
}

/**
 * Idempotent: if a keyframe exists at playheadTime for this (entity, property),
 * it is updated in place; otherwise a new keyframe is added (creating a track
 * if needed).
 */
export function autoKey(opts: AutoKeyOptions): void {
  const { store, animationId, playheadTime, target, value } = opts;
  const doc: Document = store.getState();
  const anim = doc.animations[animationId];
  if (!anim) return;

  let track = findTrack(anim, target);
  if (!track) {
    const trackId = newId();
    store.dispatch(addTrack({ animationId, trackId, target }));
    // Re-read state to get the just-inserted track.
    const updated = store.getState().animations[animationId];
    track = updated?.tracks[trackId] ?? null;
    if (!track) return;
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
    return;
  }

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
