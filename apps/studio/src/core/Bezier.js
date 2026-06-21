/**
 * Cubic Bezier easing for keyframes.
 *
 * Convention matches CSS `cubic-bezier(x1, y1, x2, y2)`:
 *   P0 = (0, 0)   — start
 *   P1 = (x1, y1) — outgoing tangent on the start key
 *   P2 = (x2, y2) — incoming tangent on the end key
 *   P3 = (1, 1)   — end
 *
 * Ported from `@s2d/animation`'s `bezier-eval.ts`. Same Newton + bisection
 * solver. Keep this file behaviour-identical so future shared math is easy.
 */

const NEWTON_ITERATIONS = 4;
const NEWTON_MIN_SLOPE = 1e-3;
const SUBDIVISION_PRECISION = 1e-7;
const SUBDIVISION_MAX_ITERATIONS = 10;

function cubic(p1, p2, t) {
  const a = 1 + 3 * (p1 - p2);
  const b = 3 * (p2 - 2 * p1);
  const c = 3 * p1;
  return ((a * t + b) * t + c) * t;
}

function cubicSlope(p1, p2, t) {
  const a = 1 + 3 * (p1 - p2);
  const b = 3 * (p2 - 2 * p1);
  const c = 3 * p1;
  return (3 * a * t + 2 * b) * t + c;
}

function solveParam(x1, x2, x) {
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
  let lo = 0, hi = 1;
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
 * Evaluate a CSS-style cubic-bezier easing curve at normalised time `t`.
 * Returns the eased value (typically in [0, 1] but may overshoot per the
 * standard easeOutBack-style convention).
 */
export function bezierEase(x1, y1, x2, y2, t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (x1 === y1 && x2 === y2) return t;
  const u = solveParam(x1, x2, t);
  return cubic(y1, y2, u);
}

/**
 * Precompute coefficients for a (p1x, p1y, p2x, p2y) tuple so per-sample
 * evaluation is allocation-free. Cache per-keyframe-pair.
 */
export function precomputeBezier(x1, y1, x2, y2) {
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

/** Hot-path: evaluate a precomputed coefficient struct at normalised time `t`. */
export function evalPrecomputed(c, t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  if (c.linear) return t;
  let u = t;
  for (let i = 0; i < NEWTON_ITERATIONS; i++) {
    const slope = (3 * c.ax * u + 2 * c.bx) * u + c.cx;
    if (slope < NEWTON_MIN_SLOPE) break;
    const cx = ((c.ax * u + c.bx) * u + c.cx) * u - t;
    u -= cx / slope;
  }
  if (u < 0 || u > 1) {
    let lo = 0, hi = 1;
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
