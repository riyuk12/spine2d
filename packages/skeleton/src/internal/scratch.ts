/**
 * Tiny scratch-buffer pool used by IK solvers to avoid allocations inside the
 * iteration loop. Mirrors the spirit of `@s2d/math`'s typed-array pool
 * (Module 2). When that pool ships, this file is the single integration
 * point — the public IK API is unchanged.
 *
 * Buffers are reused across calls but never across re-entrant calls; the
 * IK solvers acquire a fixed set of slots up front and release them on
 * return.
 */

import type { Mat3 } from '../types.js';

const MAT3_POOL: Mat3[] = [];
const VEC2_POOL: Float32Array[] = [];

export function acquireMat3(): Mat3 {
  const m = MAT3_POOL.pop();
  if (m) {
    m[0] = 1;
    m[1] = 0;
    m[2] = 0;
    m[3] = 1;
    m[4] = 0;
    m[5] = 0;
    return m;
  }
  const fresh = new Float32Array(6) as Mat3;
  fresh[0] = 1;
  fresh[3] = 1;
  return fresh;
}

export function releaseMat3(m: Mat3): void {
  MAT3_POOL.push(m);
}

export function acquireVec2(): Float32Array {
  const v = VEC2_POOL.pop();
  if (v) {
    v[0] = 0;
    v[1] = 0;
    return v;
  }
  return new Float32Array(2);
}

export function releaseVec2(v: Float32Array): void {
  VEC2_POOL.push(v);
}

/** Test-only: clear pools so leak assertions are reproducible. */
export function _resetPoolsForTests(): void {
  MAT3_POOL.length = 0;
  VEC2_POOL.length = 0;
}
