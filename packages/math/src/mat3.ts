import { type Mat3, type ReadonlyMat3, type ReadonlyVec2, type Vec2 } from './types.js';

/**
 * 3x3 column-major matrix for 2D affine transforms.
 *
 * Layout:
 *   [0] m00  [3] m10  [6] m20      ( a  c  tx )
 *   [1] m01  [4] m11  [7] m21  =   ( b  d  ty )
 *   [2] m02  [5] m12  [8] m22      ( 0  0  1  )
 *
 * For pure 2D affine the third row is always (0, 0, 1).
 */

export function create(): Mat3 {
  const m = new Float32Array(9) as Mat3;
  m[0] = 1;
  m[4] = 1;
  m[8] = 1;
  return m;
}

export function identity(out: Mat3): Mat3 {
  out[0] = 1;
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;
  out[4] = 1;
  out[5] = 0;
  out[6] = 0;
  out[7] = 0;
  out[8] = 1;
  return out;
}

export function copy(out: Mat3, a: ReadonlyMat3): Mat3 {
  out[0] = a[0] as number;
  out[1] = a[1] as number;
  out[2] = a[2] as number;
  out[3] = a[3] as number;
  out[4] = a[4] as number;
  out[5] = a[5] as number;
  out[6] = a[6] as number;
  out[7] = a[7] as number;
  out[8] = a[8] as number;
  return out;
}

/**
 * Build a 2D affine matrix from Translation, Rotation, Scale.
 *
 * Equivalent to `T * R * S`. Suitable for bone local transforms.
 */
export function fromTRS(
  out: Mat3,
  tx: number,
  ty: number,
  angle: number,
  sx: number,
  sy: number,
): Mat3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  out[0] = c * sx;
  out[1] = s * sx;
  out[2] = 0;
  // `-s * sy` produces -0 when s=0, which leaks signed zeros into downstream
  // matrices and breaks deep-equality comparisons; subtract from +0 to keep
  // the zero sign positive without changing any non-zero result.
  out[3] = 0 - s * sy;
  out[4] = c * sy;
  out[5] = 0;
  out[6] = tx;
  out[7] = ty;
  out[8] = 1;
  return out;
}

/** out = a * b (column-major; applies b first, then a). */
export function multiply(out: Mat3, a: ReadonlyMat3, b: ReadonlyMat3): Mat3 {
  const a00 = a[0] as number;
  const a01 = a[1] as number;
  const a02 = a[2] as number;
  const a10 = a[3] as number;
  const a11 = a[4] as number;
  const a12 = a[5] as number;
  const a20 = a[6] as number;
  const a21 = a[7] as number;
  const a22 = a[8] as number;

  const b00 = b[0] as number;
  const b01 = b[1] as number;
  const b02 = b[2] as number;
  const b10 = b[3] as number;
  const b11 = b[4] as number;
  const b12 = b[5] as number;
  const b20 = b[6] as number;
  const b21 = b[7] as number;
  const b22 = b[8] as number;

  out[0] = b00 * a00 + b01 * a10 + b02 * a20;
  out[1] = b00 * a01 + b01 * a11 + b02 * a21;
  out[2] = b00 * a02 + b01 * a12 + b02 * a22;
  out[3] = b10 * a00 + b11 * a10 + b12 * a20;
  out[4] = b10 * a01 + b11 * a11 + b12 * a21;
  out[5] = b10 * a02 + b11 * a12 + b12 * a22;
  out[6] = b20 * a00 + b21 * a10 + b22 * a20;
  out[7] = b20 * a01 + b21 * a11 + b22 * a21;
  out[8] = b20 * a02 + b21 * a12 + b22 * a22;
  return out;
}

/** Invert a 3x3 matrix. Returns out unchanged if singular (det ~ 0). */
export function invert(out: Mat3, a: ReadonlyMat3): Mat3 {
  const a00 = a[0] as number;
  const a01 = a[1] as number;
  const a02 = a[2] as number;
  const a10 = a[3] as number;
  const a11 = a[4] as number;
  const a12 = a[5] as number;
  const a20 = a[6] as number;
  const a21 = a[7] as number;
  const a22 = a[8] as number;

  const b01 = a22 * a11 - a12 * a21;
  const b11 = -a22 * a10 + a12 * a20;
  const b21 = a21 * a10 - a11 * a20;

  let det = a00 * b01 + a01 * b11 + a02 * b21;
  if (det === 0) {
    return out;
  }
  det = 1 / det;

  out[0] = b01 * det;
  out[1] = (-a22 * a01 + a02 * a21) * det;
  out[2] = (a12 * a01 - a02 * a11) * det;
  out[3] = b11 * det;
  out[4] = (a22 * a00 - a02 * a20) * det;
  out[5] = (-a12 * a00 + a02 * a10) * det;
  out[6] = b21 * det;
  out[7] = (-a21 * a00 + a01 * a20) * det;
  out[8] = (a11 * a00 - a01 * a10) * det;
  return out;
}

export function determinant(a: ReadonlyMat3): number {
  const a00 = a[0] as number;
  const a01 = a[1] as number;
  const a02 = a[2] as number;
  const a10 = a[3] as number;
  const a11 = a[4] as number;
  const a12 = a[5] as number;
  const a20 = a[6] as number;
  const a21 = a[7] as number;
  const a22 = a[8] as number;
  return (
    a00 * (a22 * a11 - a12 * a21) +
    a01 * (-a22 * a10 + a12 * a20) +
    a02 * (a21 * a10 - a11 * a20)
  );
}

/** Transform a 2D point through a 2D affine matrix (treats v as having w=1). */
export function transformVec2(out: Vec2, v: ReadonlyVec2, m: ReadonlyMat3): Vec2 {
  const x = v[0] as number;
  const y = v[1] as number;
  out[0] = (m[0] as number) * x + (m[3] as number) * y + (m[6] as number);
  out[1] = (m[1] as number) * x + (m[4] as number) * y + (m[7] as number);
  return out;
}

/** Transform a 2D direction (no translation). */
export function transformDir2(out: Vec2, v: ReadonlyVec2, m: ReadonlyMat3): Vec2 {
  const x = v[0] as number;
  const y = v[1] as number;
  out[0] = (m[0] as number) * x + (m[3] as number) * y;
  out[1] = (m[1] as number) * x + (m[4] as number) * y;
  return out;
}

export function translate(out: Mat3, a: ReadonlyMat3, x: number, y: number): Mat3 {
  const a00 = a[0] as number;
  const a01 = a[1] as number;
  const a02 = a[2] as number;
  const a10 = a[3] as number;
  const a11 = a[4] as number;
  const a12 = a[5] as number;
  const a20 = a[6] as number;
  const a21 = a[7] as number;
  const a22 = a[8] as number;
  out[0] = a00;
  out[1] = a01;
  out[2] = a02;
  out[3] = a10;
  out[4] = a11;
  out[5] = a12;
  out[6] = x * a00 + y * a10 + a20;
  out[7] = x * a01 + y * a11 + a21;
  out[8] = x * a02 + y * a12 + a22;
  return out;
}

export function rotate(out: Mat3, a: ReadonlyMat3, angle: number): Mat3 {
  const a00 = a[0] as number;
  const a01 = a[1] as number;
  const a02 = a[2] as number;
  const a10 = a[3] as number;
  const a11 = a[4] as number;
  const a12 = a[5] as number;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  out[0] = c * a00 + s * a10;
  out[1] = c * a01 + s * a11;
  out[2] = c * a02 + s * a12;
  out[3] = c * a10 - s * a00;
  out[4] = c * a11 - s * a01;
  out[5] = c * a12 - s * a02;
  out[6] = a[6] as number;
  out[7] = a[7] as number;
  out[8] = a[8] as number;
  return out;
}

export function scale(out: Mat3, a: ReadonlyMat3, sx: number, sy: number): Mat3 {
  out[0] = sx * (a[0] as number);
  out[1] = sx * (a[1] as number);
  out[2] = sx * (a[2] as number);
  out[3] = sy * (a[3] as number);
  out[4] = sy * (a[4] as number);
  out[5] = sy * (a[5] as number);
  out[6] = a[6] as number;
  out[7] = a[7] as number;
  out[8] = a[8] as number;
  return out;
}
