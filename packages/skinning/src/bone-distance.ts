/**
 * Point-to-bone geometry helpers.
 *
 * A bone, in world space, is the line segment from `getBoneWorldPosition`
 * (origin) to `getBoneWorldTip` (origin + length along the bone's local +X
 * axis). All routines are pure and allocation-free when supplied with a
 * scratch buffer.
 */

import type { Skeleton } from '@s2d/skeleton';
import { getBoneWorldPosition, getBoneWorldTip } from '@s2d/skeleton';

/** Reusable scratch — these helpers are call-on-demand from the editor only. */
const _origin = new Float32Array(2);
const _tip = new Float32Array(2);

/**
 * Squared distance from `(vx, vy)` to the bone's world-space line segment.
 *
 * Using squared distance throughout avoids a `sqrt` in the hot path of the
 * auto-weight loop (`exp(-d² / σ²)` already wants `d²`).
 */
export function distanceToBoneSquared(
  vx: number,
  vy: number,
  bone: number,
  skeleton: Skeleton,
): number {
  getBoneWorldPosition(skeleton, bone, _origin);
  getBoneWorldTip(skeleton, bone, _tip);
  return pointSegmentDistanceSquared(vx, vy, _origin[0]!, _origin[1]!, _tip[0]!, _tip[1]!);
}

/** Convenience: Euclidean distance from a vertex to a bone segment. */
export function distanceToBone(
  vertex: { x: number; y: number },
  bone: number,
  skeleton: Skeleton,
): number {
  return Math.sqrt(distanceToBoneSquared(vertex.x, vertex.y, bone, skeleton));
}

/**
 * Closest point on bone's world-space segment to `(vx, vy)`, written into
 * `out` (length-2 Float32Array).
 */
export function closestPointOnBone(
  vertex: { x: number; y: number },
  bone: number,
  skeleton: Skeleton,
  out: Float32Array,
): Float32Array {
  getBoneWorldPosition(skeleton, bone, _origin);
  getBoneWorldTip(skeleton, bone, _tip);
  closestPointOnSegment(vertex.x, vertex.y, _origin[0]!, _origin[1]!, _tip[0]!, _tip[1]!, out);
  return out;
}

/**
 * Point-to-segment squared distance with degenerate-segment handling
 * (zero-length bones fall back to point-distance from the origin).
 */
export function pointSegmentDistanceSquared(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-20) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}

/** Closest-point-on-segment, written into `out` (length-2). */
export function closestPointOnSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  out: Float32Array,
): Float32Array {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-20) {
    out[0] = ax;
    out[1] = ay;
    return out;
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  out[0] = ax + t * dx;
  out[1] = ay + t * dy;
  return out;
}

/**
 * Standard 2D segment-segment intersection test (proper crossing only —
 * collinear overlap returns `false`). Used by the auto-weight visibility
 * pass to detect bones occluded by constraint edges.
 */
export function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const d1 = cross(dx - cx, dy - cy, ax - cx, ay - cy);
  const d2 = cross(dx - cx, dy - cy, bx - cx, by - cy);
  const d3 = cross(bx - ax, by - ay, cx - ax, cy - ay);
  const d4 = cross(bx - ax, by - ay, dx - ax, dy - ay);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
    ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function cross(ux: number, uy: number, vx: number, vy: number): number {
  return ux * vy - uy * vx;
}
