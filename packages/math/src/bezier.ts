import { type ReadonlyVec2, type Vec2 } from './types.js';

/**
 * Cubic Bezier evaluation and CSS-style timing curve solving.
 */

/**
 * Evaluate a 2D cubic Bezier at parameter t in [0, 1].
 * Writes into `out`.
 */
export function evalCubic(
  out: Vec2,
  p0: ReadonlyVec2,
  p1: ReadonlyVec2,
  p2: ReadonlyVec2,
  p3: ReadonlyVec2,
  t: number,
): Vec2 {
  const omt = 1 - t;
  const omt2 = omt * omt;
  const omt3 = omt2 * omt;
  const t2 = t * t;
  const t3 = t2 * t;
  const b0 = omt3;
  const b1 = 3 * omt2 * t;
  const b2 = 3 * omt * t2;
  const b3 = t3;
  out[0] =
    b0 * (p0[0] as number) +
    b1 * (p1[0] as number) +
    b2 * (p2[0] as number) +
    b3 * (p3[0] as number);
  out[1] =
    b0 * (p0[1] as number) +
    b1 * (p1[1] as number) +
    b2 * (p2[1] as number) +
    b3 * (p3[1] as number);
  return out;
}

/** Scalar cubic Bezier with endpoints fixed at 0 and 1 (timing form). */
export function evalCubic1D(p1: number, p2: number, t: number): number {
  // P0=0, P3=1 specialization
  const omt = 1 - t;
  return 3 * omt * omt * t * p1 + 3 * omt * t * t * p2 + t * t * t;
}

const NEWTON_ITERATIONS = 4;
const NEWTON_MIN_SLOPE = 0.001;
const SUBDIV_PRECISION = 1e-7;
const SUBDIV_MAX_ITERATIONS = 10;

function cubicBezier(t: number, a1: number, a2: number): number {
  return ((1 - 3 * a2 + 3 * a1) * t * t + (3 * a2 - 6 * a1)) * t * t + 3 * a1 * t;
}

function cubicBezierSlope(t: number, a1: number, a2: number): number {
  return 3 * (1 - 3 * a2 + 3 * a1) * t * t + 2 * (3 * a2 - 6 * a1) * t + 3 * a1;
}

function binarySubdivide(x: number, a: number, b: number, x1: number, x2: number): number {
  let currentX: number;
  let currentT: number;
  let i = 0;
  let lo = a;
  let hi = b;
  do {
    currentT = lo + (hi - lo) / 2;
    currentX = cubicBezier(currentT, x1, x2) - x;
    if (currentX > 0) {
      hi = currentT;
    } else {
      lo = currentT;
    }
  } while (Math.abs(currentX) > SUBDIV_PRECISION && ++i < SUBDIV_MAX_ITERATIONS);
  return currentT;
}

function newtonRaphsonIterate(x: number, guessT: number, x1: number, x2: number): number {
  let t = guessT;
  for (let i = 0; i < NEWTON_ITERATIONS; i++) {
    const slope = cubicBezierSlope(t, x1, x2);
    if (slope === 0) return t;
    const currentX = cubicBezier(t, x1, x2) - x;
    t -= currentX / slope;
  }
  return t;
}

/**
 * Evaluate a CSS-style cubic-bezier(x1, y1, x2, y2) easing function at `t`.
 *
 * Both endpoints are fixed at (0,0) and (1,1). Uses Newton-Raphson with
 * binary subdivision fallback (same approach as Chromium/Firefox).
 * Returns the y value at parameter where x == t.
 */
export function evalEase(x1: number, y1: number, x2: number, y2: number, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  // Linear shortcut
  if (x1 === y1 && x2 === y2) return t;

  const initialSlope = cubicBezierSlope(t, x1, x2);
  let tForX: number;
  if (initialSlope >= NEWTON_MIN_SLOPE) {
    tForX = newtonRaphsonIterate(t, t, x1, x2);
  } else if (initialSlope === 0) {
    tForX = t;
  } else {
    tForX = binarySubdivide(t, 0, 1, x1, x2);
  }
  return cubicBezier(tForX, y1, y2);
}

/** Derivative of the 2D cubic at parameter t. */
export function tangentCubic(
  out: Vec2,
  p0: ReadonlyVec2,
  p1: ReadonlyVec2,
  p2: ReadonlyVec2,
  p3: ReadonlyVec2,
  t: number,
): Vec2 {
  const omt = 1 - t;
  const c0 = 3 * omt * omt;
  const c1 = 6 * omt * t;
  const c2 = 3 * t * t;
  out[0] =
    c0 * ((p1[0] as number) - (p0[0] as number)) +
    c1 * ((p2[0] as number) - (p1[0] as number)) +
    c2 * ((p3[0] as number) - (p2[0] as number));
  out[1] =
    c0 * ((p1[1] as number) - (p0[1] as number)) +
    c1 * ((p2[1] as number) - (p1[1] as number)) +
    c2 * ((p3[1] as number) - (p2[1] as number));
  return out;
}
