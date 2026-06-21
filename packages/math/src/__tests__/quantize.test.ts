import { describe, expect, it } from 'vitest';
import {
  floatToInt16,
  int16ToFloat,
  floatToInt8,
  int8ToFloat,
  floatToUint8,
  uint8ToFloat,
  quantizeNormalized,
} from '../quantize.js';

describe('quantize', () => {
  it('int16 endpoints map to extreme values', () => {
    expect(floatToInt16(-1, -1, 1)).toBe(-32768);
    expect(floatToInt16(1, -1, 1)).toBe(32767);
    expect(floatToInt16(0, -1, 1)).toBeCloseTo(0, -1);
  });

  it('int16 clamps out-of-range', () => {
    expect(floatToInt16(-5, -1, 1)).toBe(-32768);
    expect(floatToInt16(5, -1, 1)).toBe(32767);
  });

  it('int16 round-trip stability', () => {
    const v = 0.314;
    const q = floatToInt16(v, -1, 1);
    const back = int16ToFloat(q, -1, 1);
    expect(floatToInt16(back, -1, 1)).toBe(q);
  });

  it('int16 zero range', () => {
    expect(floatToInt16(7, 3, 3)).toBe(0);
  });

  it('int8 endpoints and round-trip', () => {
    expect(floatToInt8(-1, -1, 1)).toBe(-128);
    expect(floatToInt8(1, -1, 1)).toBe(127);
    const v = 0.42;
    const q = floatToInt8(v, -1, 1);
    expect(floatToInt8(int8ToFloat(q, -1, 1), -1, 1)).toBe(q);
    expect(floatToInt8(5, 3, 3)).toBe(0);
  });

  it('uint8 endpoints and round-trip', () => {
    expect(floatToUint8(0, 0, 1)).toBe(0);
    expect(floatToUint8(1, 0, 1)).toBe(255);
    expect(floatToUint8(-1, 0, 1)).toBe(0);
    expect(floatToUint8(2, 0, 1)).toBe(255);
    const v = 0.3;
    const q = floatToUint8(v, 0, 1);
    expect(floatToUint8(uint8ToFloat(q, 0, 1), 0, 1)).toBe(q);
    expect(floatToUint8(7, 3, 3)).toBe(0);
  });

  it('quantizeNormalized sums to 255 for typical weights', () => {
    const out = new Uint8Array(4);
    quantizeNormalized(out, [0.4, 0.3, 0.2, 0.1]);
    let sum = 0;
    for (let i = 0; i < 4; i++) sum += out[i] as number;
    expect(sum).toBe(255);
  });

  it('quantizeNormalized handles unnormalized inputs', () => {
    const out = new Uint8Array(3);
    quantizeNormalized(out, [10, 20, 70]); // sum = 100
    let sum = 0;
    for (let i = 0; i < 3; i++) sum += out[i] as number;
    expect(sum).toBe(255);
  });

  it('quantizeNormalized zero-sum concentrates on first slot', () => {
    const out = new Uint8Array(4);
    quantizeNormalized(out, [0, 0, 0, 0]);
    expect(out[0]).toBe(255);
    expect(out[1]).toBe(0);
    expect(out[2]).toBe(0);
    expect(out[3]).toBe(0);
  });

  it('quantizeNormalized clamps negative weights to zero', () => {
    const out = new Uint8Array(3);
    quantizeNormalized(out, [-1, 1, 1]);
    let sum = 0;
    for (let i = 0; i < 3; i++) sum += out[i] as number;
    expect(sum).toBe(255);
    expect(out[0]).toBe(0);
  });

  it('quantizeNormalized empty input is a no-op', () => {
    const out = new Uint8Array(0);
    quantizeNormalized(out, []);
    expect(out.length).toBe(0);
  });

  it('quantizeNormalized single weight', () => {
    const out = new Uint8Array(1);
    quantizeNormalized(out, [0.5]);
    expect(out[0]).toBe(255);
  });
});
