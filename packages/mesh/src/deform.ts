/**
 * Free-form deform tracks: sparse per-vertex offsets keyframed over time.
 *
 * Wire format mirrors §6 of PLAN.md:
 *  - `vertexIndices` — Uint16 set of mesh vertex indices that animate at all.
 *    Length === V (sparse vertex count).
 *  - `keyframeTimes`  — Uint16 monotonically increasing times (ms quantised).
 *    Length === K (keyframe count).
 *  - `offsets`        — Int16 packed as K · V · 2 (per-keyframe block of
 *    [dx, dy] pairs aligned to `vertexIndices`).
 *
 * This module:
 *  - Decodes / samples the track at an arbitrary time (LERP between adjacent
 *    keyframes, clamped at boundaries).
 *  - Applies the result on top of a rest-pose interleaved vertex buffer
 *    `[x, y, u, v]·N` and writes into an output buffer (caller-owned).
 *
 * Offsets are stored quantised; see `quantize.ts` for the encode/decode pair
 * used during serialization. At runtime we treat them as raw int16 deltas
 * because (a) the per-mesh scale is known statically, and (b) this avoids the
 * per-frame multiply in the hot path.
 *
 * NOTE: this file does not multiply by a dequantisation scale — call
 * `dequantizeOffset(scaleX, scaleY, ...)` when applying if you stored
 * sub-pixel deltas. For unit (pixel) deltas the raw int16 works as-is.
 */

import type { Mesh } from './types.js';

export interface DeformTrack {
  meshId: string;
  /** Vertex indices into the mesh that this track animates. Length V. */
  vertexIndices: Uint16Array;
  /** K · V · 2 int16 deltas, row-major by keyframe. */
  offsets: Int16Array;
  /** Sample times in ms (or any monotonic unit). Length K. */
  keyframeTimes: Uint16Array;
  /** Per-axis dequantisation scale applied to int16 deltas. Defaults to 1. */
  scaleX?: number;
  scaleY?: number;
}

/**
 * Sample the track at `time` and apply offsets to a rest-pose mesh vertex
 * buffer, writing to `out` (or a fresh Float32Array if omitted).
 *
 *  - `restVertices` — interleaved [x, y, u, v]·N (rest pose). Read-only.
 *  - `out` length must equal `restVertices.length`. Reused across frames.
 *
 * Returns the output buffer.
 *
 * Algorithm: copy rest → out; binary search the keyframe interval; for each
 * sparse vertex apply (1-t)·k0 + t·k1.
 */
export function applyDeform(
  restVertices: Float32Array,
  track: DeformTrack,
  time: number,
  out?: Float32Array,
): Float32Array {
  const dst = out ?? new Float32Array(restVertices.length);
  if (dst !== restVertices) dst.set(restVertices);

  const K = track.keyframeTimes.length;
  const V = track.vertexIndices.length;
  if (K === 0 || V === 0) return dst;

  const sx = track.scaleX ?? 1;
  const sy = track.scaleY ?? 1;

  // Locate keyframe interval [k0, k1] with k0 <= time <= k1 by binary search.
  let k0: number;
  let k1: number;
  let alpha: number;
  if (time <= (track.keyframeTimes[0] ?? 0)) {
    k0 = 0;
    k1 = 0;
    alpha = 0;
  } else if (time >= (track.keyframeTimes[K - 1] ?? 0)) {
    k0 = K - 1;
    k1 = K - 1;
    alpha = 0;
  } else {
    let lo = 0;
    let hi = K - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      const t = track.keyframeTimes[mid]!;
      if (t <= time) lo = mid;
      else hi = mid;
    }
    k0 = lo;
    k1 = lo + 1;
    const t0 = track.keyframeTimes[k0]!;
    const t1 = track.keyframeTimes[k1]!;
    alpha = t1 === t0 ? 0 : (time - t0) / (t1 - t0);
  }

  const stride = V * 2;
  const base0 = k0 * stride;
  const base1 = k1 * stride;

  for (let i = 0; i < V; i++) {
    const vi = track.vertexIndices[i]!;
    const dx0 = track.offsets[base0 + i * 2]!;
    const dy0 = track.offsets[base0 + i * 2 + 1]!;
    const dx1 = track.offsets[base1 + i * 2]!;
    const dy1 = track.offsets[base1 + i * 2 + 1]!;
    const dx = (dx0 + (dx1 - dx0) * alpha) * sx;
    const dy = (dy0 + (dy1 - dy0) * alpha) * sy;
    const off = vi * 4;
    dst[off] = restVertices[off]! + dx;
    dst[off + 1] = restVertices[off + 1]! + dy;
    // UV (off+2, off+3) is left untouched — deform never animates UVs.
  }

  return dst;
}

/**
 * Build a DeformTrack from a dense list of (time → {vertexIdx → [dx,dy]}) frames.
 * Vertices that never move at any keyframe are dropped from `vertexIndices`.
 *
 * This is a convenience for tests and editor authoring — production data is
 * produced by the export pipeline (§16).
 */
export function buildDeformTrack(
  meshId: string,
  frames: Array<{ time: number; offsets: Map<number, [number, number]> }>,
  opts?: { scaleX?: number; scaleY?: number },
): DeformTrack {
  // Collect every vertex that moves at any keyframe.
  const animated = new Set<number>();
  for (const f of frames) for (const k of f.offsets.keys()) animated.add(k);
  const vertexIndices = new Uint16Array(Array.from(animated).sort((a, b) => a - b));
  const idxOf = new Map<number, number>();
  vertexIndices.forEach((v, i) => idxOf.set(v, i));

  const K = frames.length;
  const V = vertexIndices.length;
  const offsets = new Int16Array(K * V * 2);
  const keyframeTimes = new Uint16Array(K);
  frames.forEach((f, k) => {
    keyframeTimes[k] = f.time;
    for (const [vi, [dx, dy]] of f.offsets) {
      const slot = idxOf.get(vi)!;
      offsets[k * V * 2 + slot * 2] = dx;
      offsets[k * V * 2 + slot * 2 + 1] = dy;
    }
  });

  const track: DeformTrack = {
    meshId,
    vertexIndices,
    offsets,
    keyframeTimes,
  };
  if (opts?.scaleX !== undefined) track.scaleX = opts.scaleX;
  if (opts?.scaleY !== undefined) track.scaleY = opts.scaleY;
  return track;
}

/** Convenience for callers that already have a rest mesh handy. */
export function applyDeformToMesh(
  mesh: Mesh,
  track: DeformTrack,
  time: number,
  out?: Float32Array,
): Float32Array {
  return applyDeform(mesh.vertices, track, time, out);
}
