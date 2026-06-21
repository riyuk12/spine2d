/**
 * Cubic Bezier evaluation for keyframe easing.
 *
 * Curve convention matches CSS `cubic-bezier(x1, y1, x2, y2)`:
 *   P0 = (0, 0)   — start
 *   P1 = (x1, y1) — outgoing tangent on the start key
 *   P2 = (x2, y2) — incoming tangent on the end key
 *   P3 = (1, 1)   — end
 *
 * Given normalized time `t` in [0,1] we must:
 *   1. Solve `bezierX(u) = t` for parameter `u` (Newton + bisection fallback).
 *   2. Return `bezierY(u)`.
 *
 * The tangent points are clamped to [0,1] in X (CSS rule) but Y is unclamped
 * to allow easing overshoot (e.g. easeOutBack-style curves).
 *
 * We mirror `@s2d/math`'s bezier helpers for consistency but reimplement here
 * (a) to avoid a runtime dep on math's curve module that may not exist yet
 * and (b) to keep the sampling hot-path self-contained and inlineable.
 */

const NEWTON_ITERATIONS = 4;
const NEWTON_MIN_SLOPE = 1e-3;
const SUBDIVISION_PRECISION = 1e-7;
const SUBDIVISION_MAX_ITERATIONS = 10;

/** Cubic polynomial value: ((a*t + b)*t + c)*t. P0=(0,0) and P3=(1,1) implied. */
function cubic(p1: number, p2: number, t: number): number {
  const a = 1 + 3 * (p1 - p2);
  const b = 3 * (p2 - 2 * p1);
  const c = 3 * p1;
  return ((a * t + b) * t + c) * t;
}

/** First derivative of the cubic above. */
function cubicSlope(p1: number, p2: number, t: number): number {
  const a = 1 + 3 * (p1 - p2);
  const b = 3 * (p2 - 2 * p1);
  const c = 3 * p1;
  return (3 * a * t + 2 * b) * t + c;
}

/** Solve for parameter `u` such that bezierX(u) === x. */
function solveParam(x1: number, x2: number, x: number): number {
  // Try Newton's method first.
  let u = x;
  for (let i = 0; i < NEWTON_ITERATIONS; i++) {
    const slope = cubicSlope(x1, x2, u);
    if (slope < NEWTON_MIN_SLOPE) break;
    const cx = cubic(x1, x2, u) - x;
    u -= cx / slope;
  }
  if (u >= 0 && u <= 1) {
    const cx = cubic(x1, x2, u);
    if (Math.abs(cx - x) < SUBDIVISION_PRECISION) return u;
  }

  // Bisection fallback (guaranteed convergence).
  let lo = 0;
  let hi = 1;
  u = x;
  for (let i = 0; i < SUBDIVISION_MAX_ITERATIONS; i++) {
    const cx = cubic(x1, x2, u) - x;
    if (Math.abs(cx) < SUBDIVISION_PRECISION) return u;
    if (cx > 0) hi = u;
    else lo = u;
    u = (lo + hi) * 0.5;
  }
  return u;
}

/**
 * Evaluate a CSS-style cubic-bezier easing curve at normalized time `t`.
 *
 * For straight linear easing the caller should skip this and lerp directly —
 * the canonical linear control points are (1/3, 1/3, 2/3, 2/3) and we detect
 * that exact case as a fast path.
 */
export function bezierEase(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  t: number,
): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  // Linear fast path.
  if (x1 === y1 && x2 === y2) return t;
  const u = solveParam(x1, x2, t);
  return cubic(y1, y2, u);
}

/**
 * Precomputed coefficient struct for hot-path bezier eval. Allocate once per
 * keyframe-pair when the track is loaded, then call `evalPrecomputed` per
 * sample.
 */
export interface BezierCoefficients {
  /** time-axis cubic coefficients */
  ax: number;
  bx: number;
  cx: number;
  /** value-axis cubic coefficients */
  ay: number;
  by: number;
  cy: number;
  /** identity-curve flag — skip solve, return t unchanged */
  linear: boolean;
}

export function precomputeBezier(x1: number, y1: number, x2: number, y2: number): BezierCoefficients {
  return {
    ax: 1 + 3 * (x1 - x2),
    bx: 3 * (x2 - 2 * x1),
    cx: 3 * x1,
    ay: 1 + 3 * (y1 - y2),
    by: 3 * (y2 - 2 * y1),
    cy: 3 * y1,
    linear: x1 === y1 && x2 === y2,
  };
}

export function evalPrecomputed(c: BezierCoefficients, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (c.linear) return t;
  // Newton then bisection on the X axis.
  let u = t;
  for (let i = 0; i < NEWTON_ITERATIONS; i++) {
    const slope = (3 * c.ax * u + 2 * c.bx) * u + c.cx;
    if (slope < NEWTON_MIN_SLOPE) break;
    const cx = ((c.ax * u + c.bx) * u + c.cx) * u - t;
    u -= cx / slope;
  }
  if (u < 0 || u > 1) {
    let lo = 0;
    let hi = 1;
    u = t;
    for (let i = 0; i < SUBDIVISION_MAX_ITERATIONS; i++) {
      const cx = ((c.ax * u + c.bx) * u + c.cx) * u - t;
      if (Math.abs(cx) < SUBDIVISION_PRECISION) break;
      if (cx > 0) hi = u;
      else lo = u;
      u = (lo + hi) * 0.5;
    }
  }
  return ((c.ay * u + c.by) * u + c.cy) * u;
}
