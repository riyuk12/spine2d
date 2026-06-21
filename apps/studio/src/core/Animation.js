/**
 * Animation evaluation helpers.
 *
 * Easing modes supported on a keyframe:
 *   - 'linear'  (default) — straight lerp between this key and the next.
 *   - 'stepped' — hold this key's value until the next key's time.
 *   - 'bezier'  — cubic-bezier eased, with per-key `outTangent` on this
 *                 key and `inTangent` on the next key.
 *
 * Tangent shape (matches `@s2d/document`'s BezierTangent):
 *   { dt: number, dv: number }
 * where `dt` is the time-fraction (0..1 of segment span) and `dv` is the
 * normalised value offset.
 *
 * Event tracks (`track.property === 'event'`) are not handled here — they
 * fire through `core/AnimationEvents.js` against the playhead delta.
 */

import { bezierEase } from './Bezier.js';

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export class AnimHelper {
  /**
   * Evaluate a single track at the given time.
   * Returns the interpolated value.
   */
  static evaluate(track, time) {
    const kfs = track.keyframes;
    if (!kfs || kfs.length === 0) return 0;
    if (time <= kfs[0].time) return kfs[0].value;
    if (time >= kfs[kfs.length - 1].time) return kfs[kfs.length - 1].value;

    // Binary search for the active segment.
    let lo = 0, hi = kfs.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (kfs[mid].time <= time) lo = mid; else hi = mid;
    }

    const k0 = kfs[lo];
    const k1 = kfs[hi];
    const span = k1.time - k0.time;
    let alpha = span > 0 ? (time - k0.time) / span : 0;
    if (alpha < 0) alpha = 0;
    else if (alpha > 1) alpha = 1;

    if (k0.easing === 'stepped') {
      alpha = 0;
    } else if (k0.easing === 'bezier' && k0.outTangent && k1.inTangent) {
      const p1x = clamp01(k0.outTangent.dt);
      const p1y = k0.outTangent.dv;
      const p2x = 1 - clamp01(k1.inTangent.dt);
      const p2y = 1 + k1.inTangent.dv;
      alpha = bezierEase(p1x, p1y, p2x, p2y, alpha);
    }
    // else linear (default)

    if (track.property === 'rotation') {
      return AnimHelper.lerpAngle(k0.value, k1.value, alpha);
    }
    return k0.value + alpha * (k1.value - k0.value);
  }

  static lerpAngle(a, b, t) {
    let diff = ((b - a) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
    return a + t * diff;
  }

  /**
   * Apply all tracks of an animation at `time` to the bone hierarchy.
   * Event tracks are skipped (dispatched separately via AnimationEvents).
   */
  static apply(animation, time, hierarchy, restTransforms) {
    if (!animation) return;
    if (restTransforms) {
      for (const [boneId, rest] of Object.entries(restTransforms)) {
        const node = hierarchy.getBone(boneId);
        if (node) Object.assign(node.localTransform, rest);
      }
    }
    for (const track of animation.tracks) {
      if (track.property === 'event') continue;
      const node = hierarchy.getBone(track.boneId);
      if (!node) continue;
      const value = AnimHelper.evaluate(track, time);
      node.localTransform[track.property] = value;
    }
  }

  /** Find or create a value track for (boneId, property). */
  static getOrCreateTrack(animation, boneId, property) {
    let track = animation.tracks.find(
      (t) => t.boneId === boneId && t.property === property && t.property !== 'event',
    );
    if (!track) {
      track = { boneId, property, keyframes: [] };
      animation.tracks.push(track);
    }
    return track;
  }

  /** Find or create an event track keyed by name. */
  static getOrCreateEventTrack(animation, name) {
    let track = animation.tracks.find(
      (t) => t.property === 'event' && t.name === name,
    );
    if (!track) {
      track = { boneId: null, property: 'event', name, keyframes: [] };
      animation.tracks.push(track);
    }
    return track;
  }

  /** Set or replace a keyframe at `time`. */
  static setKeyframe(track, time, value, easing = 'linear') {
    time = Math.round(time * 1000) / 1000;
    const idx = track.keyframes.findIndex((k) => Math.abs(k.time - time) < 0.001);
    if (idx >= 0) {
      track.keyframes[idx].value = value;
      track.keyframes[idx].easing = easing;
    } else {
      track.keyframes.push({ time, value, easing });
      track.keyframes.sort((a, b) => a.time - b.time);
    }
  }

  /** Delete keyframe nearest to `time` (within 5ms). */
  static deleteKeyframe(track, time) {
    const idx = track.keyframes.findIndex((k) => Math.abs(k.time - time) < 0.005);
    if (idx >= 0) track.keyframes.splice(idx, 1);
  }
}
