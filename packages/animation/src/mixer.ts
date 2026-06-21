/**
 * AnimationMixer — weighted blend of multiple AnimationSampler layers.
 *
 * Each layer has:
 *   - sampler:   the underlying AnimationSampler
 *   - time:      per-layer playhead (ms)
 *   - weight:    overall layer weight (0..1)
 *   - mask?:     optional BoneMask gating which bones the layer affects
 *   - fade:      optional ramp toward `targetWeight` over `fadeDuration` ms
 *
 * Each tick:
 *   1. advance time and update fade weights
 *   2. sample each layer into its own scratch Pose
 *   3. weighted-blend into the caller's output Pose
 *
 * Scratch poses are allocated once per layer at `addLayer()` time so `tick()`
 * is allocation-free.
 *
 * Rotation blending: we slerp pose-space (cos, sin) pairs — converting back
 * to angle would be lossy and the cos/sin pair is already a unit vector when
 * coming out of the sampler, so we lerp+renormalize for a true short-arc
 * blend.
 */

import type { BoneMask } from './mask.js';
import { createPose } from './pose.js';
import type { AnimationSampler } from './sampler.js';
import type { SkeletonLike } from './skeleton-shim.js';
import {
  BONE_COS,
  BONE_SIN,
  BONE_STRIDE,
  BONE_SX,
  BONE_SY,
  BONE_TX,
  BONE_TY,
  type Pose,
} from './types.js';

interface Layer {
  sampler: AnimationSampler;
  time: number;
  weight: number;
  targetWeight: number;
  fadeFrom: number;
  fadeDuration: number;
  fadeElapsed: number;
  mask: BoneMask | null;
  scratch: Pose;
  /** Playback speed multiplier (1 = real-time). */
  speed: number;
}

export class AnimationMixer {
  readonly skeleton: SkeletonLike;
  private readonly layers: Layer[] = [];

  constructor(skeleton: SkeletonLike) {
    this.skeleton = skeleton;
  }

  /** Number of currently-registered layers. */
  get layerCount(): number {
    return this.layers.length;
  }

  /**
   * Register a new layer. Returns a numeric id (= insertion index) used by
   * `crossfade()` / `removeLayer()`.
   *
   * `mask` defaults to null which means "affect every bone with full weight".
   */
  addLayer(sampler: AnimationSampler, weight: number, mask?: BoneMask): number {
    const layer: Layer = {
      sampler,
      time: 0,
      weight,
      targetWeight: weight,
      fadeFrom: weight,
      fadeDuration: 0,
      fadeElapsed: 0,
      mask: mask ?? null,
      scratch: createPose(this.skeleton),
      speed: 1,
    };
    this.layers.push(layer);
    return this.layers.length - 1;
  }

  removeLayer(id: number): void {
    if (id < 0 || id >= this.layers.length) return;
    this.layers.splice(id, 1);
  }

  setTime(id: number, time: number): void {
    const l = this.layers[id];
    if (l === undefined) return;
    l.time = time;
    l.sampler.seek(time);
  }

  setSpeed(id: number, speed: number): void {
    const l = this.layers[id];
    if (l === undefined) return;
    l.speed = speed;
  }

  setWeight(id: number, weight: number): void {
    const l = this.layers[id];
    if (l === undefined) return;
    l.weight = weight;
    l.targetWeight = weight;
    l.fadeFrom = weight;
    l.fadeDuration = 0;
    l.fadeElapsed = 0;
  }

  /**
   * Begin a fade from the layer's current weight toward `target` over
   * `duration` ms. Call with `target=0` to fade out.
   */
  fadeTo(id: number, target: number, duration: number): void {
    const l = this.layers[id];
    if (l === undefined) return;
    l.fadeFrom = l.weight;
    l.targetWeight = target;
    l.fadeDuration = Math.max(0, duration);
    l.fadeElapsed = 0;
  }

  /**
   * Convenience: fade `fromId` to 0 and `toId` to 1 simultaneously over
   * `duration` ms — the classic state-machine crossfade primitive.
   */
  crossfade(fromId: number, toId: number, duration: number): void {
    this.fadeTo(fromId, 0, duration);
    this.fadeTo(toId, 1, duration);
  }

  /**
   * Advance every layer by `dt` ms and blend results into `outPose`. Zero
   * allocations.
   */
  tick(dt: number, outPose: Pose): void {
    const layers = this.layers;
    // 1. Tick fades + advance time + sample each layer.
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      if (l === undefined) continue;
      if (l.fadeDuration > 0) {
        l.fadeElapsed += dt;
        if (l.fadeElapsed >= l.fadeDuration) {
          l.weight = l.targetWeight;
          l.fadeDuration = 0;
        } else {
          const t = l.fadeElapsed / l.fadeDuration;
          l.weight = l.fadeFrom + (l.targetWeight - l.fadeFrom) * t;
        }
      }
      l.time += dt * l.speed;
      l.sampler.sample(l.time, l.scratch);
    }

    // 2. Blend layers into outPose.
    this.blend(outPose);
  }

  /** Sample without advancing time (e.g. for a static pose preview). */
  evaluate(outPose: Pose): void {
    for (let i = 0; i < this.layers.length; i++) {
      const l = this.layers[i];
      if (l === undefined) continue;
      l.sampler.sample(l.time, l.scratch);
    }
    this.blend(outPose);
  }

  // --- internal ---------------------------------------------------------

  private blend(out: Pose): void {
    const layers = this.layers;
    const boneCount = out.bonesLocal.length / BONE_STRIDE;

    // Reset to identity so unmasked bones stay neutral.
    for (let i = 0; i < boneCount; i++) {
      const o = i * BONE_STRIDE;
      out.bonesLocal[o + BONE_TX] = 0;
      out.bonesLocal[o + BONE_TY] = 0;
      out.bonesLocal[o + BONE_COS] = 1;
      out.bonesLocal[o + BONE_SIN] = 0;
      out.bonesLocal[o + BONE_SX] = 1;
      out.bonesLocal[o + BONE_SY] = 1;
    }

    if (layers.length === 0) return;

    // Per-bone running weight sum — needed to normalize when total > 0.
    // We bound it by the worst case but avoid allocating each frame by
    // computing on the fly: compute sum then re-blend would double-pass.
    // Instead: do the blend pass and renormalize rotation at the end.
    // To stay allocation-free we use the layers' first scratch as scratch
    // for weights? No — simpler: iterate twice but keep weights in a
    // mixer-owned Float32Array sized at construction.
    if (this.weightSum.length < boneCount) {
      this.weightSum = new Float32Array(boneCount);
    }
    const sum = this.weightSum;
    for (let i = 0; i < boneCount; i++) sum[i] = 0;

    for (let li = 0; li < layers.length; li++) {
      const l = layers[li];
      if (l === undefined) continue;
      const lw = l.weight;
      if (lw <= 0) continue;
      const src = l.scratch.bonesLocal;
      const mask = l.mask;
      for (let i = 0; i < boneCount; i++) {
        const mw = mask === null ? 1 : mask.get(i);
        const w = lw * mw;
        if (w <= 0) continue;
        const o = i * BONE_STRIDE;
        // bonesLocal is a Float32Array sized boneCount*BONE_STRIDE; reads return number.
        out.bonesLocal[o + BONE_TX] = out.bonesLocal[o + BONE_TX]! + (src[o + BONE_TX] ?? 0) * w;
        out.bonesLocal[o + BONE_TY] = out.bonesLocal[o + BONE_TY]! + (src[o + BONE_TY] ?? 0) * w;
        out.bonesLocal[o + BONE_COS] = out.bonesLocal[o + BONE_COS]! + ((src[o + BONE_COS] ?? 1) - 1) * w; // delta from identity
        out.bonesLocal[o + BONE_SIN] = out.bonesLocal[o + BONE_SIN]! + (src[o + BONE_SIN] ?? 0) * w;
        out.bonesLocal[o + BONE_SX] = out.bonesLocal[o + BONE_SX]! + ((src[o + BONE_SX] ?? 1) - 1) * w;
        out.bonesLocal[o + BONE_SY] = out.bonesLocal[o + BONE_SY]! + ((src[o + BONE_SY] ?? 1) - 1) * w;
        sum[i] = (sum[i] ?? 0) + w;
      }
    }

    // Restore identity-baseline for translate/rotate/scale + renormalize
    // rotation pair so (cos, sin) is a unit vector after blending.
    for (let i = 0; i < boneCount; i++) {
      const o = i * BONE_STRIDE;
      // bonesLocal indices below o + BONE_STRIDE are in-bounds.
      out.bonesLocal[o + BONE_COS] = out.bonesLocal[o + BONE_COS]! + 1;
      out.bonesLocal[o + BONE_SX] = out.bonesLocal[o + BONE_SX]! + 1;
      out.bonesLocal[o + BONE_SY] = out.bonesLocal[o + BONE_SY]! + 1;
      const c = out.bonesLocal[o + BONE_COS] ?? 1;
      const s = out.bonesLocal[o + BONE_SIN] ?? 0;
      const len = Math.hypot(c, s);
      if (len > 0) {
        out.bonesLocal[o + BONE_COS] = c / len;
        out.bonesLocal[o + BONE_SIN] = s / len;
      } else {
        out.bonesLocal[o + BONE_COS] = 1;
        out.bonesLocal[o + BONE_SIN] = 0;
      }
    }
  }

  private weightSum: Float32Array = new Float32Array(0);
}
