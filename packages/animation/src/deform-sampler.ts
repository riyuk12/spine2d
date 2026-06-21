/**
 * Sparse deform-track sampler.
 *
 * A deform track animates per-vertex offsets on a single mesh. Storage is
 * sparse: only the vertex indices the track actually animates are listed.
 *
 * The track's `value` Float32Array for each keyframe is laid out as:
 *   [dx0, dy0, dx1, dy1, ..., dxK, dyK]
 * where K = vertexIndices.length - 1.
 *
 * Caller passes the destination buffer (typically the mesh's per-frame
 * vertex-offset scratch) and we write only the listed vertices.
 */

import type { Track } from './types.js';
import { Interp } from './types.js';

export interface DeformTrack {
  /** Mesh index this deform applies to. */
  meshIndex: number;
  /** Sparse list of vertex indices animated by this track. */
  vertexIndices: Uint16Array;
  /** Underlying property track — type must be TrackType.Deform. */
  track: Track;
}

/**
 * Sample a deform track at time `t` and write into `outOffsets`.
 *
 * `outOffsets` has 2 floats per mesh vertex (dx, dy). We only touch the
 * indices listed in `deform.vertexIndices` — other vertices are left
 * untouched (caller is responsible for resetting them, e.g. via fill(0) at
 * frame start, if multiple deform tracks may overwrite each other).
 *
 * Returns the cursor position (last-evaluated keyframe index) so callers can
 * cache it for O(1) sequential sampling on the next call.
 */
export function sampleDeform(
  deform: DeformTrack,
  time: number,
  outOffsets: Float32Array,
  cursor: number,
): number {
  const keys = deform.track.keyframes;
  const n = keys.length;
  if (n === 0) return 0;

  // Advance cursor.
  let c = cursor;
  if (c >= n) c = n - 1;
  while (c + 1 < n) {
    const next = keys[c + 1];
    if (next === undefined) break;
    if (next.time > time) break;
    c++;
  }
  // Re-seek backwards if needed.
  while (c > 0) {
    const cur = keys[c];
    if (cur === undefined) break;
    if (cur.time <= time) break;
    c--;
  }

  const k0 = keys[c];
  if (k0 === undefined) return c;
  const k1 = c + 1 < n ? keys[c + 1] : undefined;

  const verts = deform.vertexIndices;
  const v0 = k0.value;

  if (k1 === undefined || time <= k0.time || k0.interp === Interp.Stepped) {
    for (let i = 0; i < verts.length; i++) {
      const vi = verts[i] ?? 0;
      const o = vi * 2;
      outOffsets[o + 0] = v0[i * 2 + 0] ?? 0;
      outOffsets[o + 1] = v0[i * 2 + 1] ?? 0;
    }
    return c;
  }

  const span = k1.time - k0.time;
  let t = span > 0 ? (time - k0.time) / span : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const v1 = k1.value;
  for (let i = 0; i < verts.length; i++) {
    const vi = verts[i] ?? 0;
    const o = vi * 2;
    const ax = v0[i * 2 + 0] ?? 0;
    const ay = v0[i * 2 + 1] ?? 0;
    const bx = v1[i * 2 + 0] ?? 0;
    const by = v1[i * 2 + 1] ?? 0;
    outOffsets[o + 0] = ax + (bx - ax) * t;
    outOffsets[o + 1] = ay + (by - ay) * t;
  }
  return c;
}
