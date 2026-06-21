/**
 * Per-bone influence mask for a single animation layer.
 *
 * Weights are uint8 in [0, 255] mapped to [0, 1] when blended.
 * Default state is fully transparent (0) — callers must opt bones in.
 *
 * The mask is intentionally a flat byte array (not a bitmap) so the mixer can
 * implement smooth per-bone fades — important for crossfading partial-body
 * layers.
 */

import type { SkeletonLike } from './skeleton-shim.js';

export class BoneMask {
  readonly weights: Uint8Array;

  constructor(boneCount: number) {
    this.weights = new Uint8Array(boneCount);
  }

  /** Set all bones to the given normalized weight (0..1). */
  fill(weight: number): void {
    this.weights.fill(clamp255(weight));
  }

  setBone(idx: number, weight: number): void {
    if (idx < 0 || idx >= this.weights.length) return;
    this.weights[idx] = clamp255(weight);
  }

  /**
   * Recursively set `weight` on `rootIdx` and every descendant in the
   * skeleton hierarchy. Uses an iterative DFS via a stack array to avoid
   * recursion depth limits on deep chains.
   *
   * Note: this *does* allocate the traversal stack — call setup-time only,
   * never per-frame.
   */
  setSubtree(skeleton: SkeletonLike, rootIdx: number, weight: number): void {
    const w = clamp255(weight);
    const bones = skeleton.bones;
    if (rootIdx < 0 || rootIdx >= bones.length) return;

    // Build child lookup: for each parent, list its children.
    // Allocation here is acceptable — setSubtree is a setup-time operation.
    const childrenOf: number[][] = new Array(bones.length);
    for (let i = 0; i < bones.length; i++) childrenOf[i] = [];
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i];
      if (b === undefined) continue;
      const p = b.parent;
      if (p >= 0 && p < bones.length) {
        const arr = childrenOf[p];
        if (arr !== undefined) arr.push(i);
      }
    }

    const stack: number[] = [rootIdx];
    while (stack.length > 0) {
      const idx = stack.pop();
      if (idx === undefined) break;
      this.weights[idx] = w;
      const kids = childrenOf[idx];
      if (kids !== undefined) {
        for (let k = 0; k < kids.length; k++) {
          const c = kids[k];
          if (c !== undefined) stack.push(c);
        }
      }
    }
  }

  /** Read weight as float in [0,1]. Out-of-range returns 0. */
  get(idx: number): number {
    if (idx < 0 || idx >= this.weights.length) return 0;
    return (this.weights[idx] ?? 0) / 255;
  }
}

function clamp255(weight: number): number {
  const w = Math.round(weight * 255);
  return w < 0 ? 0 : w > 255 ? 255 : w;
}
