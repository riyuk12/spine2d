import { describe, expect, it } from 'vitest';
import {
  cubicBezier,
  keyframeValueAsNumber,
  pxToValue,
  sampleBezierSegment,
  sampleSegmentPx,
  valueToPx,
} from '../curve-render.js';
import type { KeyframeDoc } from '@s2d/document';

describe('cubicBezier', () => {
  it('passes through (0,0) at t=0 and (1,1) at t=1', () => {
    expect(cubicBezier(0, 0.42, 0, 0.58, 1)).toEqual({ x: 0, y: 0 });
    const r = cubicBezier(1, 0.42, 0, 0.58, 1);
    expect(r.x).toBeCloseTo(1, 9);
    expect(r.y).toBeCloseTo(1, 9);
  });

  it('linear-like control points stay near the diagonal', () => {
    const r = cubicBezier(0.5, 1 / 3, 1 / 3, 2 / 3, 2 / 3);
    // exact straight line at t=0.5.
    expect(r.y).toBeCloseTo(0.5, 9);
  });
});

describe('valueToPx ↔ pxToValue', () => {
  const vp = { zoom: 100, scroll: 0, width: 100, valueMin: -1, valueMax: 1, height: 200 };

  it('round-trip', () => {
    for (const v of [-1, -0.3, 0, 0.7, 1]) {
      const px = valueToPx(vp, v);
      expect(pxToValue(vp, px)).toBeCloseTo(v, 9);
    }
  });

  it('inverts axis (large value at small y)', () => {
    expect(valueToPx(vp, vp.valueMax)).toBeCloseTo(0, 6);
    expect(valueToPx(vp, vp.valueMin)).toBeCloseTo(vp.height, 6);
  });
});

describe('keyframeValueAsNumber', () => {
  it('handles number, array, bool', () => {
    expect(keyframeValueAsNumber(kf(1))).toBe(1);
    expect(keyframeValueAsNumber(kf([0.5, 0.25]))).toBe(0.5);
    expect(keyframeValueAsNumber(kf(true))).toBe(1);
    expect(keyframeValueAsNumber(kf(false))).toBe(0);
    expect(keyframeValueAsNumber(kf('hi'))).toBe(0);
  });
});

describe('sampleBezierSegment & sampleSegmentPx', () => {
  it('linear segment produces 2 points', () => {
    const k0 = kf(0, { time: 0, interpolation: 'linear' });
    const k1 = kf(1, { time: 1, interpolation: 'linear' });
    const pts = sampleSegmentPx(
      { zoom: 100, scroll: 0, width: 100, valueMin: 0, valueMax: 1, height: 100 },
      k0,
      k1,
    );
    expect(pts).toHaveLength(2);
  });

  it('stepped segment produces 3 points (square corner)', () => {
    const k0 = kf(0, { time: 0, interpolation: 'stepped' });
    const k1 = kf(1, { time: 1, interpolation: 'stepped' });
    const pts = sampleSegmentPx(
      { zoom: 100, scroll: 0, width: 100, valueMin: 0, valueMax: 1, height: 100 },
      k0,
      k1,
    );
    expect(pts).toHaveLength(3);
  });

  it('bezier easing matches known cubic-bezier samples', () => {
    // Standard ease (0.42, 0, 0.58, 1): at t=0.5 y should be 0.5 by symmetry.
    const s = sampleBezierSegment(0.5, { dt: 0.42, dv: 0 }, { dt: 0.42, dv: 0 });
    expect(s.y).toBeCloseTo(0.5, 6);
  });

  it('bezier samples are monotonic in x for default easing', () => {
    const k0 = kf(0, { time: 0, interpolation: 'bezier', outTangent: { dt: 0.25, dv: 0 } });
    const k1 = kf(1, { time: 1, interpolation: 'bezier', inTangent: { dt: 0.25, dv: 0 } });
    const pts = sampleSegmentPx(
      { zoom: 200, scroll: 0, width: 400, valueMin: 0, valueMax: 1, height: 100 },
      k0,
      k1,
    );
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i]!.x).toBeGreaterThanOrEqual(pts[i - 1]!.x);
    }
  });
});

function kf(value: KeyframeDoc['value'], extra: Partial<KeyframeDoc> = {}): KeyframeDoc {
  return {
    id: 'k',
    time: 0,
    value,
    interpolation: 'linear',
    ...extra,
  };
}
