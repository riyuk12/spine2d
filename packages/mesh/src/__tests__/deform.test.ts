import { describe, expect, it } from 'vitest';
import { applyDeform, buildDeformTrack } from '../deform.js';
import {
  computeOffsetBounds,
  dequantizeOffsets,
  quantizeOffsets,
} from '../quantize.js';

describe('deform sampling', () => {
  it('LERPs offsets at the midpoint between two keyframes', () => {
    // Single vertex, two keyframes: t=0 → +(0,0); t=10 → +(10, -20).
    const track = buildDeformTrack('m', [
      { time: 0, offsets: new Map([[0, [0, 0]]]) },
      { time: 10, offsets: new Map([[0, [10, -20]]]) },
    ]);
    const rest = new Float32Array([5, 5, 0, 0]); // one vertex (x,y,u,v)
    const out = applyDeform(rest, track, 5);
    expect(out[0]).toBeCloseTo(10); // 5 + 5
    expect(out[1]).toBeCloseTo(-5); // 5 + (-10)
    // UV untouched
    expect(out[2]).toBe(0);
    expect(out[3]).toBe(0);
  });

  it('clamps before first / after last keyframe', () => {
    const track = buildDeformTrack('m', [
      { time: 5, offsets: new Map([[0, [1, 2]]]) },
      { time: 10, offsets: new Map([[0, [5, 6]]]) },
    ]);
    const rest = new Float32Array([0, 0, 0, 0]);
    const before = applyDeform(rest, track, 0);
    expect(before[0]).toBe(1);
    expect(before[1]).toBe(2);
    const after = applyDeform(rest, track, 100);
    expect(after[0]).toBe(5);
    expect(after[1]).toBe(6);
  });

  it('only animates vertices in the sparse index set', () => {
    const track = buildDeformTrack('m', [
      { time: 0, offsets: new Map([[1, [0, 0]]]) },
      { time: 10, offsets: new Map([[1, [10, 10]]]) },
    ]);
    const rest = new Float32Array([
      1, 2, 0, 0, // vertex 0 (untouched)
      3, 4, 0, 0, // vertex 1 (animated)
    ]);
    const out = applyDeform(rest, track, 5);
    expect(out[0]).toBe(1);
    expect(out[1]).toBe(2);
    expect(out[4]).toBeCloseTo(8); // 3 + 5
    expect(out[5]).toBeCloseTo(9); // 4 + 5
  });
});

describe('quantize round-trip', () => {
  it('preserves values within ~1/32767 of the bound', () => {
    const src = new Float32Array([0, 0, 1.5, -3.25, 0.1, 0.05, -1.5, 3.25]);
    const bounds = computeOffsetBounds(src);
    const q = quantizeOffsets(src, bounds);
    const dq = dequantizeOffsets(q);
    for (let i = 0; i < src.length; i++) {
      const tol = (Math.max(bounds.x, bounds.y) / 32767) * 2;
      expect(Math.abs(dq[i]! - src[i]!)).toBeLessThanOrEqual(tol);
    }
  });
});
