/**
 * AnimationSampler — evaluate an Animation at a given time and write into a
 * Pose buffer.
 *
 * Hot-path rules:
 *   - Zero allocations inside sample().
 *   - Per-track cursor enables O(1) sequential advance during normal playback.
 *   - `seek(t)` resets cursors via binary search for random access.
 *
 * Interpolation:
 *   - Stepped: hold previous keyframe value until the next.
 *   - Linear : straight lerp for translate/scale/color/deform; slerp via
 *              cos/sin for rotation tracks (so values can be authored as
 *              (cos, sin) pairs in the keyframe `value` slots and we
 *              interpolate them as a unit vector and renormalize).
 *   - Bezier : easing curve in [0,1] then lerp.
 */

import { evalPrecomputed, precomputeBezier, type BezierCoefficients } from './bezier-eval.js';
import { EventEmitter } from './events.js';
import type { SkeletonLike } from './skeleton-shim.js';
import {
  BONE_COS,
  BONE_SIN,
  BONE_STRIDE,
  BONE_SX,
  BONE_SY,
  BONE_TX,
  BONE_TY,
  Interp,
  TrackType,
  type Animation,
  type Keyframe,
  type Pose,
  type Track,
} from './types.js';

/**
 * Cached cubic bezier coefficients per (track, keyframe-pair). Built lazily
 * on first sample of a given pair and stored in a flat array indexed by
 * `trackIndex * maxKeysPerTrack + keyIndex`. We use a sparse Map for sanity
 * since track lengths vary wildly.
 */
type BezierCache = Map<number, BezierCoefficients>;

export class AnimationSampler {
  readonly animation: Animation;
  readonly skeleton: SkeletonLike;

  /** Per-track index of the most-recent keyframe at or before the current time. */
  readonly cursors: Uint16Array;

  /** Last sample time in ms — used for event range emission. */
  private lastTime = 0;

  readonly events = new EventEmitter();

  /** Lazily populated bezier coefficient cache, keyed by trackIdx*0x10000+keyIdx. */
  private readonly bezierCache: BezierCache = new Map();

  constructor(animation: Animation, skeleton: SkeletonLike) {
    this.animation = animation;
    this.skeleton = skeleton;
    this.cursors = new Uint16Array(animation.tracks.length);
  }

  /** Reset all cursors to 0. Equivalent to seek(0). */
  reset(): void {
    this.cursors.fill(0);
    this.lastTime = 0;
  }

  /**
   * Random-access seek. Binary searches each track to position its cursor
   * at the greatest keyframe with `time <= t`. O(T * log K).
   */
  seek(time: number): void {
    const tracks = this.animation.tracks;
    for (let i = 0; i < tracks.length; i++) {
      const tr = tracks[i];
      if (tr === undefined) continue;
      this.cursors[i] = binarySearchKey(tr.keyframes, time);
    }
    this.lastTime = time;
  }

  /**
   * Sample at `time` (milliseconds) into `outPose`. Zero allocations.
   *
   * If `time >= lastTime` the cursor advances forward; otherwise we
   * automatically `seek(time)` first to keep results identical across access
   * patterns.
   */
  sample(time: number, outPose: Pose): void {
    if (time < this.lastTime) this.seek(time);

    const tracks = this.animation.tracks;
    for (let i = 0; i < tracks.length; i++) {
      const tr = tracks[i];
      if (tr === undefined) continue;
      this.sampleTrack(i, tr, time, outPose);
    }

    // Emit events that fell into (lastTime, time].
    if (this.animation.events.length > 0 && time > this.lastTime) {
      this.events.emitInRange(this.animation.events, this.lastTime, time);
    }
    this.lastTime = time;
  }

  /** Advance the sampler by `dt` ms and emit events for the range crossed. */
  advance(dt: number, outPose: Pose): void {
    this.sample(this.lastTime + dt, outPose);
  }

  // --- internal ---------------------------------------------------------

  private sampleTrack(trackIdx: number, track: Track, time: number, out: Pose): void {
    const keys = track.keyframes;
    const n = keys.length;
    if (n === 0) return;

    // Advance cursor forward — usually 0 or 1 steps per frame.
    let c = this.cursors[trackIdx] ?? 0;
    if (c >= n) c = n - 1;
    while (c + 1 < n) {
      const nextKey = keys[c + 1];
      if (nextKey === undefined) break;
      if (nextKey.time > time) break;
      c++;
    }
    this.cursors[trackIdx] = c;

    const k0 = keys[c];
    if (k0 === undefined) return;
    const k1 = c + 1 < n ? keys[c + 1] : undefined;

    if (k1 === undefined || time <= k0.time) {
      this.writeTrack(track, k0.value, 0, k0, out);
      return;
    }

    // Compute normalized t in [0,1].
    const span = k1.time - k0.time;
    let t = span > 0 ? (time - k0.time) / span : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;

    let alpha: number;
    if (k0.interp === Interp.Stepped) {
      alpha = 0;
    } else if (k0.interp === Interp.Bezier) {
      alpha = this.evalBezier(trackIdx, c, k0, t);
    } else {
      alpha = t;
    }

    this.writeTrack(track, k0.value, alpha, k0, out, k1.value);
  }

  private evalBezier(trackIdx: number, keyIdx: number, k0: Keyframe, t: number): number {
    const key = trackIdx * 0x10000 + keyIdx;
    let coef = this.bezierCache.get(key);
    if (coef === undefined) {
      const out = k0.tangentOut ?? [0.42, 0];
      const inn = k0.tangentIn ?? [0.58, 1];
      // CSS convention: x1=out[0], y1=out[1], x2=in[0], y2=in[1].
      coef = precomputeBezier(out[0], out[1], inn[0], inn[1]);
      this.bezierCache.set(key, coef);
    }
    return evalPrecomputed(coef, t);
  }

  /**
   * Write the interpolated value for a single track into the pose buffer.
   * `alpha` in [0,1]; `v1` may be omitted for end-of-track / stepped writes
   * in which case `v0` is written verbatim.
   */
  private writeTrack(
    track: Track,
    v0: Float32Array,
    alpha: number,
    _k0: Keyframe,
    out: Pose,
    v1?: Float32Array,
  ): void {
    const target = track.targetIndex;
    switch (track.type) {
      case TrackType.BoneTranslate: {
        const o = target * BONE_STRIDE;
        const tx0 = v0[0] ?? 0;
        const ty0 = v0[1] ?? 0;
        if (v1 === undefined || alpha === 0) {
          out.bonesLocal[o + BONE_TX] = tx0;
          out.bonesLocal[o + BONE_TY] = ty0;
        } else {
          const tx1 = v1[0] ?? 0;
          const ty1 = v1[1] ?? 0;
          out.bonesLocal[o + BONE_TX] = tx0 + (tx1 - tx0) * alpha;
          out.bonesLocal[o + BONE_TY] = ty0 + (ty1 - ty0) * alpha;
        }
        break;
      }
      case TrackType.BoneRotate: {
        const o = target * BONE_STRIDE;
        // Keyframe values stored as a single radian — convert to (cos,sin)
        // and slerp via the shortest arc to avoid wraparound artifacts.
        const a0 = v0[0] ?? 0;
        if (v1 === undefined || alpha === 0) {
          out.bonesLocal[o + BONE_COS] = Math.cos(a0);
          out.bonesLocal[o + BONE_SIN] = Math.sin(a0);
        } else {
          const a1raw = v1[0] ?? 0;
          // Shortest arc — wrap delta into [-PI, PI].
          let d = a1raw - a0;
          const TAU = Math.PI * 2;
          d -= TAU * Math.floor((d + Math.PI) / TAU);
          const a = a0 + d * alpha;
          out.bonesLocal[o + BONE_COS] = Math.cos(a);
          out.bonesLocal[o + BONE_SIN] = Math.sin(a);
        }
        break;
      }
      case TrackType.BoneScale: {
        const o = target * BONE_STRIDE;
        const sx0 = v0[0] ?? 1;
        const sy0 = v0[1] ?? 1;
        if (v1 === undefined || alpha === 0) {
          out.bonesLocal[o + BONE_SX] = sx0;
          out.bonesLocal[o + BONE_SY] = sy0;
        } else {
          const sx1 = v1[0] ?? 1;
          const sy1 = v1[1] ?? 1;
          out.bonesLocal[o + BONE_SX] = sx0 + (sx1 - sx0) * alpha;
          out.bonesLocal[o + BONE_SY] = sy0 + (sy1 - sy0) * alpha;
        }
        break;
      }
      case TrackType.SlotColor: {
        // Interpolate 4 floats, pack as RGBA8.
        let r = v0[0] ?? 1;
        let g = v0[1] ?? 1;
        let b = v0[2] ?? 1;
        let a = v0[3] ?? 1;
        if (v1 !== undefined && alpha !== 0) {
          r += ((v1[0] ?? 1) - r) * alpha;
          g += ((v1[1] ?? 1) - g) * alpha;
          b += ((v1[2] ?? 1) - b) * alpha;
          a += ((v1[3] ?? 1) - a) * alpha;
        }
        out.slotColors[target] = packRgba(r, g, b, a);
        break;
      }
      case TrackType.SlotAttachment: {
        // Stepped only — pick the active key's attachment index.
        out.slotAttachments[target] = (v0[0] ?? -1) | 0;
        break;
      }
      case TrackType.DrawOrder: {
        // value is an array of slot indices in draw order.
        const n = Math.min(v0.length, out.drawOrder.length);
        for (let i = 0; i < n; i++) out.drawOrder[i] = (v0[i] ?? 0) | 0;
        break;
      }
      case TrackType.Deform:
      case TrackType.Event:
        // Handled by deform-sampler / event emitter.
        break;
    }
  }
}

/**
 * Find the greatest index i such that keys[i].time <= t.
 * Returns 0 if t < keys[0].time. Returns keys.length-1 if t >= last.
 */
function binarySearchKey(keys: readonly Keyframe[], t: number): number {
  if (keys.length === 0) return 0;
  let lo = 0;
  let hi = keys.length - 1;
  const first = keys[0];
  const last = keys[hi];
  if (first === undefined || t <= first.time) return 0;
  if (last === undefined || t >= last.time) return hi;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    const k = keys[mid];
    if (k === undefined) break;
    if (k.time <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function packRgba(r: number, g: number, b: number, a: number): number {
  const R = clampByte(r * 255);
  const G = clampByte(g * 255);
  const B = clampByte(b * 255);
  const A = clampByte(a * 255);
  // Little-endian RGBA packed in a uint32 (matches a Uint8Array view).
  return ((A << 24) | (B << 16) | (G << 8) | R) >>> 0;
}

function clampByte(v: number): number {
  const x = v | 0;
  return x < 0 ? 0 : x > 255 ? 255 : x;
}
