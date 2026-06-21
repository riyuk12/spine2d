import { EPSILON, type ReadonlyVec2, type Vec2 } from './types.js';

/** Allocate a new Vec2. Avoid in hot paths — use the pool instead. */
export function create(x = 0, y = 0): Vec2 {
  const v = new Float32Array(2) as Vec2;
  v[0] = x;
  v[1] = y;
  return v;
}

export function set(out: Vec2, x: number, y: number): Vec2 {
  out[0] = x;
  out[1] = y;
  return out;
}

export function copy(out: Vec2, a: ReadonlyVec2): Vec2 {
  out[0] = a[0] as number;
  out[1] = a[1] as number;
  return out;
}

export function add(out: Vec2, a: ReadonlyVec2, b: ReadonlyVec2): Vec2 {
  out[0] = (a[0] as number) + (b[0] as number);
  out[1] = (a[1] as number) + (b[1] as number);
  return out;
}

export function sub(out: Vec2, a: ReadonlyVec2, b: ReadonlyVec2): Vec2 {
  out[0] = (a[0] as number) - (b[0] as number);
  out[1] = (a[1] as number) - (b[1] as number);
  return out;
}

export function mul(out: Vec2, a: ReadonlyVec2, b: ReadonlyVec2): Vec2 {
  out[0] = (a[0] as number) * (b[0] as number);
  out[1] = (a[1] as number) * (b[1] as number);
  return out;
}

export function scale(out: Vec2, a: ReadonlyVec2, s: number): Vec2 {
  out[0] = (a[0] as number) * s;
  out[1] = (a[1] as number) * s;
  return out;
}

export function dot(a: ReadonlyVec2, b: ReadonlyVec2): number {
  return (a[0] as number) * (b[0] as number) + (a[1] as number) * (b[1] as number);
}

/** 2D cross product returns the z-component (scalar). */
export function cross(a: ReadonlyVec2, b: ReadonlyVec2): number {
  return (a[0] as number) * (b[1] as number) - (a[1] as number) * (b[0] as number);
}

export function length(a: ReadonlyVec2): number {
  const x = a[0] as number;
  const y = a[1] as number;
  return Math.hypot(x, y);
}

export function lengthSquared(a: ReadonlyVec2): number {
  const x = a[0] as number;
  const y = a[1] as number;
  return x * x + y * y;
}

export function normalize(out: Vec2, a: ReadonlyVec2): Vec2 {
  const x = a[0] as number;
  const y = a[1] as number;
  const lenSq = x * x + y * y;
  if (lenSq > 0) {
    const inv = 1 / Math.sqrt(lenSq);
    out[0] = x * inv;
    out[1] = y * inv;
  } else {
    out[0] = 0;
    out[1] = 0;
  }
  return out;
}

export function lerp(out: Vec2, a: ReadonlyVec2, b: ReadonlyVec2, t: number): Vec2 {
  const ax = a[0] as number;
  const ay = a[1] as number;
  out[0] = ax + ((b[0] as number) - ax) * t;
  out[1] = ay + ((b[1] as number) - ay) * t;
  return out;
}

export function distance(a: ReadonlyVec2, b: ReadonlyVec2): number {
  return Math.hypot((a[0] as number) - (b[0] as number), (a[1] as number) - (b[1] as number));
}

export function distanceSquared(a: ReadonlyVec2, b: ReadonlyVec2): number {
  const dx = (a[0] as number) - (b[0] as number);
  const dy = (a[1] as number) - (b[1] as number);
  return dx * dx + dy * dy;
}

export function equals(a: ReadonlyVec2, b: ReadonlyVec2, epsilon: number = EPSILON): boolean {
  return (
    Math.abs((a[0] as number) - (b[0] as number)) <= epsilon &&
    Math.abs((a[1] as number) - (b[1] as number)) <= epsilon
  );
}

export function exactEquals(a: ReadonlyVec2, b: ReadonlyVec2): boolean {
  return (a[0] as number) === (b[0] as number) && (a[1] as number) === (b[1] as number);
}

export function negate(out: Vec2, a: ReadonlyVec2): Vec2 {
  out[0] = -(a[0] as number);
  out[1] = -(a[1] as number);
  return out;
}

/** In-place reset to (0, 0). */
export function zero(out: Vec2): Vec2 {
  out[0] = 0;
  out[1] = 0;
  return out;
}
