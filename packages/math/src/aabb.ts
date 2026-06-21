import * as vec2 from './vec2.js';
import { type ReadonlyVec2, type Vec2 } from './types.js';

/**
 * Axis-aligned bounding box in 2D. Stored as two Vec2 references —
 * callers own the storage, so an AABB never allocates on its own
 * unless `create()` is called.
 */
export interface AABB {
  min: Vec2;
  max: Vec2;
}

export function create(): AABB {
  return {
    min: vec2.create(Infinity, Infinity),
    max: vec2.create(-Infinity, -Infinity),
  };
}

/** Reset to the empty box. expand/fromPoints will populate it. */
export function reset(out: AABB): AABB {
  out.min[0] = Infinity;
  out.min[1] = Infinity;
  out.max[0] = -Infinity;
  out.max[1] = -Infinity;
  return out;
}

export function set(out: AABB, minX: number, minY: number, maxX: number, maxY: number): AABB {
  out.min[0] = minX;
  out.min[1] = minY;
  out.max[0] = maxX;
  out.max[1] = maxY;
  return out;
}

export function copy(out: AABB, a: AABB): AABB {
  out.min[0] = a.min[0] as number;
  out.min[1] = a.min[1] as number;
  out.max[0] = a.max[0] as number;
  out.max[1] = a.max[1] as number;
  return out;
}

/** Expand to include a single point. */
export function expand(out: AABB, p: ReadonlyVec2): AABB {
  const x = p[0] as number;
  const y = p[1] as number;
  if (x < (out.min[0] as number)) out.min[0] = x;
  if (y < (out.min[1] as number)) out.min[1] = y;
  if (x > (out.max[0] as number)) out.max[0] = x;
  if (y > (out.max[1] as number)) out.max[1] = y;
  return out;
}

/** Expand to include another box. */
export function expandAABB(out: AABB, b: AABB): AABB {
  if ((b.min[0] as number) < (out.min[0] as number)) out.min[0] = b.min[0] as number;
  if ((b.min[1] as number) < (out.min[1] as number)) out.min[1] = b.min[1] as number;
  if ((b.max[0] as number) > (out.max[0] as number)) out.max[0] = b.max[0] as number;
  if ((b.max[1] as number) > (out.max[1] as number)) out.max[1] = b.max[1] as number;
  return out;
}

export function contains(a: AABB, p: ReadonlyVec2): boolean {
  const x = p[0] as number;
  const y = p[1] as number;
  return (
    x >= (a.min[0] as number) &&
    x <= (a.max[0] as number) &&
    y >= (a.min[1] as number) &&
    y <= (a.max[1] as number)
  );
}

export function containsAABB(a: AABB, b: AABB): boolean {
  return (
    (b.min[0] as number) >= (a.min[0] as number) &&
    (b.max[0] as number) <= (a.max[0] as number) &&
    (b.min[1] as number) >= (a.min[1] as number) &&
    (b.max[1] as number) <= (a.max[1] as number)
  );
}

export function intersects(a: AABB, b: AABB): boolean {
  return !(
    (a.max[0] as number) < (b.min[0] as number) ||
    (a.min[0] as number) > (b.max[0] as number) ||
    (a.max[1] as number) < (b.min[1] as number) ||
    (a.min[1] as number) > (b.max[1] as number)
  );
}

/**
 * Build an AABB enclosing a flat point list (x0,y0,x1,y1,...).
 * Resets `out` first. Returns out with infinities if `points` is empty.
 */
export function fromPoints(out: AABB, points: ArrayLike<number>): AABB {
  reset(out);
  const n = points.length;
  for (let i = 0; i + 1 < n; i += 2) {
    const x = points[i] as number;
    const y = points[i + 1] as number;
    if (x < (out.min[0] as number)) out.min[0] = x;
    if (y < (out.min[1] as number)) out.min[1] = y;
    if (x > (out.max[0] as number)) out.max[0] = x;
    if (y > (out.max[1] as number)) out.max[1] = y;
  }
  return out;
}

export function width(a: AABB): number {
  return (a.max[0] as number) - (a.min[0] as number);
}

export function height(a: AABB): number {
  return (a.max[1] as number) - (a.min[1] as number);
}

export function isEmpty(a: AABB): boolean {
  return (a.max[0] as number) < (a.min[0] as number) || (a.max[1] as number) < (a.min[1] as number);
}

export function center(out: Vec2, a: AABB): Vec2 {
  out[0] = ((a.min[0] as number) + (a.max[0] as number)) * 0.5;
  out[1] = ((a.min[1] as number) + (a.max[1] as number)) * 0.5;
  return out;
}
