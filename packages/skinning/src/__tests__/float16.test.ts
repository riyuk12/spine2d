import { describe, expect, it } from 'vitest';

import {
  fromFloat16,
  fromUnorm16,
  toFloat16,
  toUnorm16,
} from '../shader-bridge.js';

describe('toFloat16 / fromFloat16', () => {
  it('round-trips zero, one, negative one, and small integers exactly', () => {
    for (const v of [0, 1, -1, 2, -2, 0.5, -0.5, 0.25, 10, 100]) {
      const round = fromFloat16(toFloat16(v));
      expect(round).toBe(v);
    }
  });

  it('round-trips common fractional values within half-precision', () => {
    // 1/3 has no exact half-float representation; just check bounded error.
    const v = 1 / 3;
    const round = fromFloat16(toFloat16(v));
    expect(Math.abs(round - v)).toBeLessThan(2 ** -10);
  });

  it('returns +/- infinity for values outside the half range', () => {
    expect(fromFloat16(toFloat16(1e6))).toBe(Infinity);
    expect(fromFloat16(toFloat16(-1e6))).toBe(-Infinity);
  });

  it('produces a 16-bit value', () => {
    expect(toFloat16(123.5)).toBeGreaterThanOrEqual(0);
    expect(toFloat16(123.5)).toBeLessThanOrEqual(0xffff);
  });
});

describe('toUnorm16 / fromUnorm16', () => {
  it('maps 0..1 to 0..65535 within one ULP', () => {
    const samples = [0, 0.25, 0.5, 0.75, 1];
    for (const v of samples) {
      const round = fromUnorm16(toUnorm16(v));
      expect(Math.abs(round - v)).toBeLessThan(1 / 0xffff + 1e-9);
    }
  });

  it('clamps out-of-range values', () => {
    expect(toUnorm16(-1)).toBe(0);
    expect(toUnorm16(2)).toBe(0xffff);
  });
});
