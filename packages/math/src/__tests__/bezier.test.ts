import { describe, expect, it } from 'vitest';
import * as bezier from '../bezier.js';
import * as vec2 from '../vec2.js';

describe('bezier', () => {
  it('evalCubic at t=0 / t=1 returns endpoints', () => {
    const p0 = vec2.create(0, 0);
    const p1 = vec2.create(1, 2);
    const p2 = vec2.create(2, -1);
    const p3 = vec2.create(3, 3);
    const out = vec2.create();
    bezier.evalCubic(out, p0, p1, p2, p3, 0);
    expect(Array.from(out)).toEqual([0, 0]);
    bezier.evalCubic(out, p0, p1, p2, p3, 1);
    expect(out[0]).toBeCloseTo(3);
    expect(out[1]).toBeCloseTo(3);
  });

  it('evalCubic at t=0.5 matches 1D specialization on x axis', () => {
    const p0 = vec2.create(0, 0);
    const p1 = vec2.create(0.33, 0);
    const p2 = vec2.create(0.66, 0);
    const p3 = vec2.create(1, 0);
    const out = vec2.create();
    bezier.evalCubic(out, p0, p1, p2, p3, 0.5);
    // linear timing for x — should match scalar form approximately
    expect(out[0]).toBeCloseTo(bezier.evalCubic1D(0.33, 0.66, 0.5), 5);
  });

  it('evalEase clamps t outside [0,1]', () => {
    expect(bezier.evalEase(0.25, 0.1, 0.25, 1, -1)).toBe(0);
    expect(bezier.evalEase(0.25, 0.1, 0.25, 1, 2)).toBe(1);
  });

  it('evalEase linear curve is identity', () => {
    for (const t of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      expect(bezier.evalEase(0, 0, 1, 1, t)).toBeCloseTo(t, 5);
    }
  });

  it('evalEase ease-in (P1=0,0 P2=1,0) is below identity', () => {
    // pushes "fast at end" — value at t=0.5 should be < 0.5
    expect(bezier.evalEase(0.42, 0, 1, 1, 0.5)).toBeLessThan(0.5);
  });

  it('evalEase ease-out is above identity in the middle', () => {
    expect(bezier.evalEase(0, 0, 0.58, 1, 0.5)).toBeGreaterThan(0.5);
  });

  it('evalEase: x1=y1=0, x2=y2=0 (degenerate near zero slope) does not throw', () => {
    const v = bezier.evalEase(0, 0, 1, 0, 0.5);
    expect(Number.isFinite(v)).toBe(true);
  });

  it('tangentCubic at endpoints', () => {
    const p0 = vec2.create(0, 0);
    const p1 = vec2.create(1, 0);
    const p2 = vec2.create(2, 0);
    const p3 = vec2.create(3, 0);
    const out = vec2.create();
    bezier.tangentCubic(out, p0, p1, p2, p3, 0);
    // tangent at t=0 is 3*(p1-p0) = (3, 0)
    expect(out[0]).toBeCloseTo(3);
    expect(out[1]).toBeCloseTo(0);
    bezier.tangentCubic(out, p0, p1, p2, p3, 1);
    expect(out[0]).toBeCloseTo(3);
    expect(out[1]).toBeCloseTo(0);
  });
});
