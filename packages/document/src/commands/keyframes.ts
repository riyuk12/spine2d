/**
 * Keyframe + track commands.
 */

import { defineCommand } from '../command.js';
import { newId } from '../ids.js';
import type {
  BezierTangent,
  Id,
  InterpolationType,
  KeyframeDoc,
} from '../types.js';

function sortKeyframeIds(
  animation: { keyframeIds: Id[] },
  keyframes: Record<Id, KeyframeDoc>,
): void {
  animation.keyframeIds.sort((a, b) => {
    const ta = keyframes[a]?.time ?? 0;
    const tb = keyframes[b]?.time ?? 0;
    return ta - tb;
  });
}

export interface AddKeyframePayload {
  animationId: Id;
  trackId: Id;
  keyframe: Omit<KeyframeDoc, 'id'> & { id?: Id };
}

export const addKeyframe = defineCommand<AddKeyframePayload>({
  type: 'keyframe/add',
  apply(draft, payload) {
    const anim = draft.animations[payload.animationId];
    if (!anim) return;
    const track = anim.tracks[payload.trackId];
    if (!track) return;
    const id = payload.keyframe.id ?? newId();
    const kf: KeyframeDoc = { ...payload.keyframe, id };
    anim.keyframes[id] = kf;
    track.keyframeIds.push(id);
    sortKeyframeIds(track, anim.keyframes);
  },
});

export interface RemoveKeyframePayload {
  animationId: Id;
  trackId: Id;
  keyframeId: Id;
}

export const removeKeyframe = defineCommand<RemoveKeyframePayload>({
  type: 'keyframe/remove',
  apply(draft, payload) {
    const anim = draft.animations[payload.animationId];
    if (!anim) return;
    const track = anim.tracks[payload.trackId];
    if (!track) return;
    const idx = track.keyframeIds.indexOf(payload.keyframeId);
    if (idx !== -1) track.keyframeIds.splice(idx, 1);
    delete anim.keyframes[payload.keyframeId];
  },
});

export interface SetKeyframeValuePayload {
  animationId: Id;
  keyframeId: Id;
  value: KeyframeDoc['value'];
  /** Optionally also retime the keyframe; the track is re-sorted. */
  time?: number;
  trackId?: Id;
}

export const setKeyframeValue = defineCommand<SetKeyframeValuePayload>({
  type: 'keyframe/setValue',
  coalesceKey: (p) => `keyframe/setValue:${p.keyframeId}`,
  apply(draft, payload) {
    const anim = draft.animations[payload.animationId];
    if (!anim) return;
    const kf = anim.keyframes[payload.keyframeId];
    if (!kf) return;
    kf.value = payload.value;
    if (payload.time !== undefined) {
      kf.time = payload.time;
      if (payload.trackId) {
        const track = anim.tracks[payload.trackId];
        if (track) sortKeyframeIds(track, anim.keyframes);
      }
    }
  },
});

export interface SetKeyframeTangentPayload {
  animationId: Id;
  keyframeId: Id;
  interpolation?: InterpolationType;
  inTangent?: BezierTangent;
  outTangent?: BezierTangent;
}

export const setKeyframeTangent = defineCommand<SetKeyframeTangentPayload>({
  type: 'keyframe/setTangent',
  coalesceKey: (p) => `keyframe/setTangent:${p.keyframeId}`,
  apply(draft, payload) {
    const anim = draft.animations[payload.animationId];
    if (!anim) return;
    const kf = anim.keyframes[payload.keyframeId];
    if (!kf) return;
    if (payload.interpolation) kf.interpolation = payload.interpolation;
    if (payload.inTangent) kf.inTangent = { ...payload.inTangent };
    if (payload.outTangent) kf.outTangent = { ...payload.outTangent };
  },
});
