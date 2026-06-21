import { EPSILON, type ReadonlyVec3, type Vec3 } from './types.js';

export function create(x = 0, y = 0, z = 0): Vec3 {
  const v = new Float32Array(3) as Vec3;
  v[0] = x;
  v[1] = y;
  v[2] = z;
  return v;
}

export function set(out: Vec3, x: number, y: number, z: number): Vec3 {
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return out;
}

export function copy(out: Vec3, a: ReadonlyVec3): Vec3 {
  out[0] = a[0] as number;
  out[1] = a[1] as number;
  out[2] = a[2] as number;
  return out;
}

export function add(out: Vec3, a: ReadonlyVec3, b: ReadonlyVec3): Vec3 {
  out[0] = (a[0] as number) + (b[0] as number);
  out[1] = (a[1] as number) + (b[1] as number);
  out[2] = (a[2] as number) + (b[2] as number);
  return out;
}

export function sub(out: Vec3, a: ReadonlyVec3, b: ReadonlyVec3): Vec3 {
  out[0] = (a[0] as number) - (b[0] as number);
  out[1] = (a[1] as number) - (b[1] as number);
  out[2] = (a[2] as number) - (b[2] as number);
  return out;
}

export function mul(out: Vec3, a: ReadonlyVec3, b: ReadonlyVec3): Vec3 {
  out[0] = (a[0] as number) * (b[0] as number);
  out[1] = (a[1] as number) * (b[1] as number);
  out[2] = (a[2] as number) * (b[2] as number);
  return out;
}

export function scale(out: Vec3, a: ReadonlyVec3, s: number): Vec3 {
  out[0] = (a[0] as number) * s;
  out[1] = (a[1] as number) * s;
  out[2] = (a[2] as number) * s;
  return out;
}

export function dot(a: ReadonlyVec3, b: ReadonlyVec3): number {
  return (
    (a[0] as number) * (b[0] as number) +
    (a[1] as number) * (b[1] as number) +
    (a[2] as number) * (b[2] as number)
  );
}

export function cross(out: Vec3, a: ReadonlyVec3, b: ReadonlyVec3): Vec3 {
  const ax = a[0] as number;
  const ay = a[1] as number;
  const az = a[2] as number;
  const bx = b[0] as number;
  const by = b[1] as number;
  const bz = b[2] as number;
  out[0] = ay * bz - az * by;
  out[1] = az * bx - ax * bz;
  out[2] = ax * by - ay * bx;
  return out;
}

export function length(a: ReadonlyVec3): number {
  return Math.hypot(a[0] as number, a[1] as number, a[2] as number);
}

export function lengthSquared(a: ReadonlyVec3): number {
  const x = a[0] as number;
  const y = a[1] as number;
  const z = a[2] as number;
  return x * x + y * y + z * z;
}

export function normalize(out: Vec3, a: ReadonlyVec3): Vec3 {
  const x = a[0] as number;
  const y = a[1] as number;
  const z = a[2] as number;
  const lenSq = x * x + y * y + z * z;
  if (lenSq > 0) {
    const inv = 1 / Math.sqrt(lenSq);
    out[0] = x * inv;
    out[1] = y * inv;
    out[2] = z * inv;
  } else {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
  }
  return out;
}

export function lerp(out: Vec3, a: ReadonlyVec3, b: ReadonlyVec3, t: number): Vec3 {
  const ax = a[0] as number;
  const ay = a[1] as number;
  const az = a[2] as number;
  out[0] = ax + ((b[0] as number) - ax) * t;
  out[1] = ay + ((b[1] as number) - ay) * t;
  out[2] = az + ((b[2] as number) - az) * t;
  return out;
}

export function distance(a: ReadonlyVec3, b: ReadonlyVec3): number {
  return Math.hypot(
    (a[0] as number) - (b[0] as number),
    (a[1] as number) - (b[1] as number),
    (a[2] as number) - (b[2] as number),
  );
}

export function equals(a: ReadonlyVec3, b: ReadonlyVec3, epsilon: number = EPSILON): boolean {
  return (
    Math.abs((a[0] as number) - (b[0] as number)) <= epsilon &&
    Math.abs((a[1] as number) - (b[1] as number)) <= epsilon &&
    Math.abs((a[2] as number) - (b[2] as number)) <= epsilon
  );
}

export function negate(out: Vec3, a: ReadonlyVec3): Vec3 {
  out[0] = -(a[0] as number);
  out[1] = -(a[1] as number);
  out[2] = -(a[2] as number);
  return out;
}

export function zero(out: Vec3): Vec3 {
  out[0] = 0;
  out[1] = 0;
  out[2] = 0;
  return out;
}
