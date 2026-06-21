import { EPSILON, type ReadonlyVec4, type Vec4 } from './types.js';

export function create(x = 0, y = 0, z = 0, w = 0): Vec4 {
  const v = new Float32Array(4) as Vec4;
  v[0] = x;
  v[1] = y;
  v[2] = z;
  v[3] = w;
  return v;
}

export function set(out: Vec4, x: number, y: number, z: number, w: number): Vec4 {
  out[0] = x;
  out[1] = y;
  out[2] = z;
  out[3] = w;
  return out;
}

export function copy(out: Vec4, a: ReadonlyVec4): Vec4 {
  out[0] = a[0] as number;
  out[1] = a[1] as number;
  out[2] = a[2] as number;
  out[3] = a[3] as number;
  return out;
}

export function add(out: Vec4, a: ReadonlyVec4, b: ReadonlyVec4): Vec4 {
  out[0] = (a[0] as number) + (b[0] as number);
  out[1] = (a[1] as number) + (b[1] as number);
  out[2] = (a[2] as number) + (b[2] as number);
  out[3] = (a[3] as number) + (b[3] as number);
  return out;
}

export function sub(out: Vec4, a: ReadonlyVec4, b: ReadonlyVec4): Vec4 {
  out[0] = (a[0] as number) - (b[0] as number);
  out[1] = (a[1] as number) - (b[1] as number);
  out[2] = (a[2] as number) - (b[2] as number);
  out[3] = (a[3] as number) - (b[3] as number);
  return out;
}

export function mul(out: Vec4, a: ReadonlyVec4, b: ReadonlyVec4): Vec4 {
  out[0] = (a[0] as number) * (b[0] as number);
  out[1] = (a[1] as number) * (b[1] as number);
  out[2] = (a[2] as number) * (b[2] as number);
  out[3] = (a[3] as number) * (b[3] as number);
  return out;
}

export function scale(out: Vec4, a: ReadonlyVec4, s: number): Vec4 {
  out[0] = (a[0] as number) * s;
  out[1] = (a[1] as number) * s;
  out[2] = (a[2] as number) * s;
  out[3] = (a[3] as number) * s;
  return out;
}

export function dot(a: ReadonlyVec4, b: ReadonlyVec4): number {
  return (
    (a[0] as number) * (b[0] as number) +
    (a[1] as number) * (b[1] as number) +
    (a[2] as number) * (b[2] as number) +
    (a[3] as number) * (b[3] as number)
  );
}

export function length(a: ReadonlyVec4): number {
  return Math.hypot(a[0] as number, a[1] as number, a[2] as number, a[3] as number);
}

export function lengthSquared(a: ReadonlyVec4): number {
  const x = a[0] as number;
  const y = a[1] as number;
  const z = a[2] as number;
  const w = a[3] as number;
  return x * x + y * y + z * z + w * w;
}

export function normalize(out: Vec4, a: ReadonlyVec4): Vec4 {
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

export function lerp(out: Vec4, a: ReadonlyVec4, b: ReadonlyVec4, t: number): Vec4 {
  const ax = a[0] as number;
  const ay = a[1] as number;
  const az = a[2] as number;
  const aw = a[3] as number;
  out[0] = ax + ((b[0] as number) - ax) * t;
  out[1] = ay + ((b[1] as number) - ay) * t;
  out[2] = az + ((b[2] as number) - az) * t;
  out[3] = aw + ((b[3] as number) - aw) * t;
  return out;
}

export function distance(a: ReadonlyVec4, b: ReadonlyVec4): number {
  return Math.hypot(
    (a[0] as number) - (b[0] as number),
    (a[1] as number) - (b[1] as number),
    (a[2] as number) - (b[2] as number),
    (a[3] as number) - (b[3] as number),
  );
}

export function equals(a: ReadonlyVec4, b: ReadonlyVec4, epsilon: number = EPSILON): boolean {
  return (
    Math.abs((a[0] as number) - (b[0] as number)) <= epsilon &&
    Math.abs((a[1] as number) - (b[1] as number)) <= epsilon &&
    Math.abs((a[2] as number) - (b[2] as number)) <= epsilon &&
    Math.abs((a[3] as number) - (b[3] as number)) <= epsilon
  );
}

export function negate(out: Vec4, a: ReadonlyVec4): Vec4 {
  out[0] = -(a[0] as number);
  out[1] = -(a[1] as number);
  out[2] = -(a[2] as number);
  out[3] = -(a[3] as number);
  return out;
}

export function zero(out: Vec4): Vec4 {
  out[0] = 0;
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;
  return out;
}
