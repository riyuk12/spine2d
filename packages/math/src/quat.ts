import { EPSILON, type Quat, type ReadonlyQuat } from './types.js';

/**
 * Quaternion (x, y, z, w). Stored as Float32Array of length 4.
 * For 2D rotations we mostly use angles, but quats are handy for
 * timeline interpolation across arbitrary axes.
 */

export function create(): Quat {
  const q = new Float32Array(4) as Quat;
  q[3] = 1;
  return q;
}

export function identity(out: Quat): Quat {
  out[0] = 0;
  out[1] = 0;
  out[2] = 0;
  out[3] = 1;
  return out;
}

export function set(out: Quat, x: number, y: number, z: number, w: number): Quat {
  out[0] = x;
  out[1] = y;
  out[2] = z;
  out[3] = w;
  return out;
}

export function copy(out: Quat, a: ReadonlyQuat): Quat {
  out[0] = a[0] as number;
  out[1] = a[1] as number;
  out[2] = a[2] as number;
  out[3] = a[3] as number;
  return out;
}

export function fromAxisAngle(out: Quat, ax: number, ay: number, az: number, angle: number): Quat {
  const h = angle * 0.5;
  const s = Math.sin(h);
  out[0] = ax * s;
  out[1] = ay * s;
  out[2] = az * s;
  out[3] = Math.cos(h);
  return out;
}

export function multiply(out: Quat, a: ReadonlyQuat, b: ReadonlyQuat): Quat {
  const ax = a[0] as number;
  const ay = a[1] as number;
  const az = a[2] as number;
  const aw = a[3] as number;
  const bx = b[0] as number;
  const by = b[1] as number;
  const bz = b[2] as number;
  const bw = b[3] as number;
  out[0] = ax * bw + aw * bx + ay * bz - az * by;
  out[1] = ay * bw + aw * by + az * bx - ax * bz;
  out[2] = az * bw + aw * bz + ax * by - ay * bx;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}

export function dot(a: ReadonlyQuat, b: ReadonlyQuat): number {
  return (
    (a[0] as number) * (b[0] as number) +
    (a[1] as number) * (b[1] as number) +
    (a[2] as number) * (b[2] as number) +
    (a[3] as number) * (b[3] as number)
  );
}

export function length(a: ReadonlyQuat): number {
  return Math.hypot(a[0] as number, a[1] as number, a[2] as number, a[3] as number);
}

export function normalize(out: Quat, a: ReadonlyQuat): Quat {
  const x = a[0] as number;
  const y = a[1] as number;
  const z = a[2] as number;
  const w = a[3] as number;
  const lenSq = x * x + y * y + z * z + w * w;
  if (lenSq > 0) {
    const inv = 1 / Math.sqrt(lenSq);
    out[0] = x * inv;
    out[1] = y * inv;
    out[2] = z * inv;
    out[3] = w * inv;
  } else {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
  }
  return out;
}

export function conjugate(out: Quat, a: ReadonlyQuat): Quat {
  out[0] = -(a[0] as number);
  out[1] = -(a[1] as number);
  out[2] = -(a[2] as number);
  out[3] = a[3] as number;
  return out;
}

/** Inverse of a unit quaternion (== conjugate for unit quats). */
export function invert(out: Quat, a: ReadonlyQuat): Quat {
  const x = a[0] as number;
  const y = a[1] as number;
  const z = a[2] as number;
  const w = a[3] as number;
  const dotV = x * x + y * y + z * z + w * w;
  if (dotV === 0) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    return out;
  }
  const inv = 1 / dotV;
  out[0] = -x * inv;
  out[1] = -y * inv;
  out[2] = -z * inv;
  out[3] = w * inv;
  return out;
}

/** Spherical linear interpolation. Output is unit-length given unit inputs. */
export function slerp(out: Quat, a: ReadonlyQuat, b: ReadonlyQuat, t: number): Quat {
  const ax = a[0] as number;
  const ay = a[1] as number;
  const az = a[2] as number;
  const aw = a[3] as number;
  let bx = b[0] as number;
  let by = b[1] as number;
  let bz = b[2] as number;
  let bw = b[3] as number;

  let cosom = ax * bx + ay * by + az * bz + aw * bw;
  if (cosom < 0) {
    cosom = -cosom;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  let scale0: number;
  let scale1: number;
  if (1 - cosom > EPSILON) {
    const omega = Math.acos(cosom);
    const sinom = Math.sin(omega);
    scale0 = Math.sin((1 - t) * omega) / sinom;
    scale1 = Math.sin(t * omega) / sinom;
  } else {
    // Inputs are nearly parallel — fall back to linear.
    scale0 = 1 - t;
    scale1 = t;
  }
  out[0] = scale0 * ax + scale1 * bx;
  out[1] = scale0 * ay + scale1 * by;
  out[2] = scale0 * az + scale1 * bz;
  out[3] = scale0 * aw + scale1 * bw;
  return out;
}

/** Normalized linear interpolation — cheaper than slerp, good enough at small t-step. */
export function nlerp(out: Quat, a: ReadonlyQuat, b: ReadonlyQuat, t: number): Quat {
  const ax = a[0] as number;
  const ay = a[1] as number;
  const az = a[2] as number;
  const aw = a[3] as number;
  let bx = b[0] as number;
  let by = b[1] as number;
  let bz = b[2] as number;
  let bw = b[3] as number;
  // Take shortest path
  if (ax * bx + ay * by + az * bz + aw * bw < 0) {
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  out[0] = ax + (bx - ax) * t;
  out[1] = ay + (by - ay) * t;
  out[2] = az + (bz - az) * t;
  out[3] = aw + (bw - aw) * t;
  return normalize(out, out);
}

export function equals(a: ReadonlyQuat, b: ReadonlyQuat, epsilon: number = EPSILON): boolean {
  return (
    Math.abs((a[0] as number) - (b[0] as number)) <= epsilon &&
    Math.abs((a[1] as number) - (b[1] as number)) <= epsilon &&
    Math.abs((a[2] as number) - (b[2] as number)) <= epsilon &&
    Math.abs((a[3] as number) - (b[3] as number)) <= epsilon
  );
}
