/**
 * Compact 2x3 affine matrix helpers used internally by @s2d/skeleton.
 *
 * Layout (6 floats):
 *   index: 0  1  2  3  4   5
 *   value: a  b  c  d  tx  ty
 *
 * Represents the 3x3 affine matrix
 *
 *   | a  c  tx |
 *   | b  d  ty |
 *   | 0  0  1  |
 *
 * applied to a column vector [x y 1]^T.
 *
 * This matches the `Mat3` brand exposed by `@s2d/math` (a `Float32Array` view)
 * but is intentionally local so the skeleton package can build independently
 * of math's runtime exports. When math ships its full Mat3 module the
 * implementations here can be swapped for re-exports without changing the
 * public surface of @s2d/skeleton.
 */

import type { Mat3 } from '../types.js';

/** Allocate a new identity 2x3 affine. */
export function createIdentity(): Mat3 {
  const m = new Float32Array(6) as Mat3;
  m[0] = 1;
  m[3] = 1;
  return m;
}

/** Allocate a new uninitialised 2x3 affine (all zeros). */
export function createZero(): Mat3 {
  return new Float32Array(6) as Mat3;
}

export function identity(out: Mat3): Mat3 {
  out[0] = 1;
  out[1] = 0;
  out[2] = 0;
  out[3] = 1;
  out[4] = 0;
  out[5] = 0;
  return out;
}

export function copy(out: Mat3, a: Mat3): Mat3 {
  out[0] = a[0]!;
  out[1] = a[1]!;
  out[2] = a[2]!;
  out[3] = a[3]!;
  out[4] = a[4]!;
  out[5] = a[5]!;
  return out;
}

export function equals(a: Mat3, b: Mat3, epsilon = 1e-5): boolean {
  return (
    Math.abs(a[0]! - b[0]!) <= epsilon &&
    Math.abs(a[1]! - b[1]!) <= epsilon &&
    Math.abs(a[2]! - b[2]!) <= epsilon &&
    Math.abs(a[3]! - b[3]!) <= epsilon &&
    Math.abs(a[4]! - b[4]!) <= epsilon &&
    Math.abs(a[5]! - b[5]!) <= epsilon
  );
}

/**
 * out = a * b, treating a and b as 3x3 affines with implicit bottom row
 * [0 0 1]. Equivalent to applying b first then a in column-vector convention.
 *
 * Safe when `out` aliases `a` or `b`.
 */
export function multiply(out: Mat3, a: Mat3, b: Mat3): Mat3 {
  const a0 = a[0]!;
  const a1 = a[1]!;
  const a2 = a[2]!;
  const a3 = a[3]!;
  const a4 = a[4]!;
  const a5 = a[5]!;
  const b0 = b[0]!;
  const b1 = b[1]!;
  const b2 = b[2]!;
  const b3 = b[3]!;
  const b4 = b[4]!;
  const b5 = b[5]!;
  out[0] = a0 * b0 + a2 * b1;
  out[1] = a1 * b0 + a3 * b1;
  out[2] = a0 * b2 + a2 * b3;
  out[3] = a1 * b2 + a3 * b3;
  out[4] = a0 * b4 + a2 * b5 + a4;
  out[5] = a1 * b4 + a3 * b5 + a5;
  return out;
}

/** Build a TRS affine: out = T(tx,ty) * R(rotRad) * S(sx,sy). */
export function fromTRS(
  out: Mat3,
  tx: number,
  ty: number,
  rotRad: number,
  sx: number,
  sy: number,
): Mat3 {
  const c = Math.cos(rotRad);
  const s = Math.sin(rotRad);
  out[0] = c * sx;
  out[1] = s * sx;
  out[2] = -s * sy;
  out[3] = c * sy;
  out[4] = tx;
  out[5] = ty;
  return out;
}

/** Replace translation, preserve rotation/scale. */
export function setTranslation(out: Mat3, tx: number, ty: number): Mat3 {
  out[4] = tx;
  out[5] = ty;
  return out;
}

export function getTranslationX(m: Mat3): number {
  return m[4]!;
}
export function getTranslationY(m: Mat3): number {
  return m[5]!;
}

/**
 * Compose translation/rotation/scale onto an existing local matrix while
 * preserving the other components. Decomposes, replaces the requested
 * component, recomposes.
 */
export function setRotation(out: Mat3, rotRad: number): Mat3 {
  const sx = Math.hypot(out[0]!, out[1]!);
  const sy = Math.hypot(out[2]!, out[3]!);
  const c = Math.cos(rotRad);
  const s = Math.sin(rotRad);
  out[0] = c * sx;
  out[1] = s * sx;
  out[2] = -s * sy;
  out[3] = c * sy;
  return out;
}

export function setScale(out: Mat3, sx: number, sy: number): Mat3 {
  const curSx = Math.hypot(out[0]!, out[1]!);
  const curSy = Math.hypot(out[2]!, out[3]!);
  // Preserve rotation: scale the existing basis vectors to the new lengths.
  if (curSx > 1e-12) {
    const k = sx / curSx;
    out[0] = out[0]! * k;
    out[1] = out[1]! * k;
  } else {
    out[0] = sx;
    out[1] = 0;
  }
  if (curSy > 1e-12) {
    const k = sy / curSy;
    out[2] = out[2]! * k;
    out[3] = out[3]! * k;
  } else {
    out[2] = 0;
    out[3] = sy;
  }
  return out;
}

/** Extract rotation in radians from an affine 2x3 (atan2 of the X basis). */
export function getRotation(m: Mat3): number {
  return Math.atan2(m[1]!, m[0]!);
}

export function getScaleX(m: Mat3): number {
  return Math.hypot(m[0]!, m[1]!);
}
export function getScaleY(m: Mat3): number {
  return Math.hypot(m[2]!, m[3]!);
}

/** Invert a 2x3 affine. Returns identity if singular. Safe when out aliases a. */
export function invert(out: Mat3, a: Mat3): Mat3 {
  const a0 = a[0]!;
  const a1 = a[1]!;
  const a2 = a[2]!;
  const a3 = a[3]!;
  const a4 = a[4]!;
  const a5 = a[5]!;
  const det = a0 * a3 - a1 * a2;
  if (Math.abs(det) < 1e-12) {
    return identity(out);
  }
  const inv = 1 / det;
  const r0 = a3 * inv;
  const r1 = -a1 * inv;
  const r2 = -a2 * inv;
  const r3 = a0 * inv;
  const r4 = -(r0 * a4 + r2 * a5);
  const r5 = -(r1 * a4 + r3 * a5);
  out[0] = r0;
  out[1] = r1;
  out[2] = r2;
  out[3] = r3;
  out[4] = r4;
  out[5] = r5;
  return out;
}

/** Transform a point (with translation). out[0..1] = M * [x y 1]^T. */
export function transformPoint(
  out: Float32Array,
  m: Mat3,
  x: number,
  y: number,
): Float32Array {
  out[0] = m[0]! * x + m[2]! * y + m[4]!;
  out[1] = m[1]! * x + m[3]! * y + m[5]!;
  return out;
}

/** Transform a direction vector (no translation). */
export function transformDir(
  out: Float32Array,
  m: Mat3,
  x: number,
  y: number,
): Float32Array {
  out[0] = m[0]! * x + m[2]! * y;
  out[1] = m[1]! * x + m[3]! * y;
  return out;
}
