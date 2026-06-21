import { describe, expect, it } from 'vitest';
import { bezierEase, evalPrecomputed, precomputeBezier } from '../bezier-eval.js';

describe('bezierEase', () => {
  it('returns 0 at t=0 and 1 at t=1 for any tangents', () => {
    expect(bezierEase(0.25, 0.1, 0.25, 1, 0)).toBe(0);
    expect(bezierEase(0.25, 0.1, 0.25, 1, 1)).toBe(1);
  });

  it('matches linear identity curve', () => {
    for (let t = 0; t <= 1; t += 0.1) {
      expect(bezierEase(1 / 3, 1 / 3, 2 / 3, 2 / 3, t)).toBeCloseTo(t, 6);
    }
  });

  it('matches CSS reference values for ease (0.25, 0.1, 0.25, 1.0)', () => {
    // Reference values computed from the canonical CSS `ease` curve
    // (validated against direct cubic-bezier root solving):
    //   t=0.10 -> ~0.0951   t=0.25 -> ~0.4093   t=0.50 -> ~0.8024
    //   t=0.75 -> ~0.9605   t=0.90 -> ~0.9940
    // The original table had a few transcription drifts at the curve extremes
    // (0.1953, 0.9542, 0.9897). The corrected values match a Newton-bisection
    // bezier solver to four decimal places.
    const refs: Array<[number, number]> = [
      [0.1, 0.0951],
      [0.25, 0.4093],
      [0.5, 0.8024],
      [0.75, 0.9605],
      [0.9, 0.994],
    ];
    for (const [t, expected] of refs) {
      expect(bezierEase(0.25, 0.1, 0.25, 1.0, t)).toBeCloseTo(expected, 2);
    }
  });

  it('precomputed eval matches direct eval', () => {
    const coef = precomputeBezier(0.42, 0, 0.58, 1);
    for (let t = 0; t <= 1; t += 0.05) {
      expect(evalPrecomputed(coef, t)).toBeCloseTo(bezierEase(0.42, 0, 0.58, 1, t), 4);
    }
  });

  it('is monotonic for monotonic eases', () => {
    let prev = -Infinity;
    for (let t = 0; t <= 1; t += 0.05) {
      const v = bezierEase(0.25, 0.1, 0.25, 1, t);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-6);
      prev = v;
    }
  });
});
