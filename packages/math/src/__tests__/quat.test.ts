import { describe, expect, it } from 'vitest';
import * as quat from '../quat.js';

describe('quat', () => {
  it('create / identity / set / copy', () => {
    const q = quat.create();
    expect(Array.from(q)).toEqual([0, 0, 0, 1]);
    const d = quat.create();
    quat.set(d, 1, 2, 3, 4);
    expect(Array.from(d)).toEqual([1, 2, 3, 4]);
    quat.identity(d);
    expect(Array.from(d)).toEqual([0, 0, 0, 1]);
    const c = quat.create();
    quat.copy(c, d);
    expect(Array.from(c)).toEqual([0, 0, 0, 1]);
  });

  it('fromAxisAngle around Z by 90 == (0,0,sin45,cos45)', () => {
    const q = quat.create();
    quat.fromAxisAngle(q, 0, 0, 1, Math.PI / 2);
    expect(q[0]).toBeCloseTo(0);
    expect(q[1]).toBeCloseTo(0);
    expect(q[2]).toBeCloseTo(Math.SQRT1_2);
    expect(q[3]).toBeCloseTo(Math.SQRT1_2);
  });

  it('multiply by identity is identity', () => {
    const a = quat.create();
    quat.fromAxisAngle(a, 0, 0, 1, 0.7);
    const id = quat.create();
    const out = quat.create();
    quat.multiply(out, a, id);
    expect(quat.equals(out, a)).toBe(true);
  });

  it('multiply composes two rotations (z 45 * z 45 == z 90)', () => {
    const a = quat.create();
    const b = quat.create();
    quat.fromAxisAngle(a, 0, 0, 1, Math.PI / 4);
    quat.fromAxisAngle(b, 0, 0, 1, Math.PI / 4);
    const out = quat.create();
    quat.multiply(out, a, b);
    const expected = quat.create();
    quat.fromAxisAngle(expected, 0, 0, 1, Math.PI / 2);
    expect(quat.equals(out, expected, 1e-5)).toBe(true);
  });

  it('dot / length / normalize', () => {
    const a = quat.create();
    quat.set(a, 0, 0, 1, 1);
    expect(quat.dot(a, a)).toBe(2);
    expect(quat.length(a)).toBeCloseTo(Math.SQRT2);
    const n = quat.create();
    quat.normalize(n, a);
    expect(quat.length(n)).toBeCloseTo(1);
  });

  it('normalize of zero quat returns zeros', () => {
    const out = quat.create();
    quat.set(out, 0, 0, 0, 0);
    quat.normalize(out, out);
    expect(Array.from(out)).toEqual([0, 0, 0, 0]);
  });

  it('conjugate flips xyz, keeps w', () => {
    const a = quat.create();
    quat.set(a, 1, 2, 3, 4);
    const out = quat.create();
    quat.conjugate(out, a);
    expect(Array.from(out)).toEqual([-1, -2, -3, 4]);
  });

  it('invert: q * q^-1 == identity for unit q', () => {
    const a = quat.create();
    quat.fromAxisAngle(a, 0, 1, 0, 1.234);
    const inv = quat.create();
    quat.invert(inv, a);
    const result = quat.create();
    quat.multiply(result, a, inv);
    expect(result[0]).toBeCloseTo(0);
    expect(result[1]).toBeCloseTo(0);
    expect(result[2]).toBeCloseTo(0);
    expect(result[3]).toBeCloseTo(1);
  });

  it('invert of zero quat returns zeros', () => {
    const out = quat.create();
    const zero = quat.create();
    quat.set(zero, 0, 0, 0, 0);
    quat.invert(out, zero);
    expect(Array.from(out)).toEqual([0, 0, 0, 0]);
  });

  it('slerp at t=0/1 returns endpoints', () => {
    const a = quat.create();
    const b = quat.create();
    quat.fromAxisAngle(a, 0, 0, 1, 0);
    quat.fromAxisAngle(b, 0, 0, 1, Math.PI / 2);
    const out = quat.create();
    quat.slerp(out, a, b, 0);
    expect(quat.equals(out, a, 1e-5)).toBe(true);
    quat.slerp(out, a, b, 1);
    expect(quat.equals(out, b, 1e-5)).toBe(true);
    // midpoint should equal 45 degree rotation
    quat.slerp(out, a, b, 0.5);
    const mid = quat.create();
    quat.fromAxisAngle(mid, 0, 0, 1, Math.PI / 4);
    expect(quat.equals(out, mid, 1e-5)).toBe(true);
  });

  it('slerp takes shortest path when dot < 0', () => {
    const a = quat.create();
    const b = quat.create();
    quat.fromAxisAngle(a, 0, 0, 1, 0);
    quat.fromAxisAngle(b, 0, 0, 1, Math.PI);
    // Negate b to force dot < 0
    b[0] = -(b[0] as number);
    b[1] = -(b[1] as number);
    b[2] = -(b[2] as number);
    b[3] = -(b[3] as number);
    const out = quat.create();
    quat.slerp(out, a, b, 0.5);
    expect(quat.length(out)).toBeCloseTo(1);
  });

  it('slerp parallel inputs fall back to linear', () => {
    const a = quat.create();
    const b = quat.create();
    quat.set(a, 0, 0, 0, 1);
    quat.set(b, 0, 0, 1e-9, 1);
    quat.normalize(b, b);
    const out = quat.create();
    quat.slerp(out, a, b, 0.5);
    expect(quat.length(out)).toBeGreaterThan(0);
  });

  it('nlerp produces unit-length output', () => {
    const a = quat.create();
    const b = quat.create();
    quat.fromAxisAngle(a, 0, 0, 1, 0);
    quat.fromAxisAngle(b, 0, 0, 1, Math.PI / 2);
    const out = quat.create();
    quat.nlerp(out, a, b, 0.3);
    expect(quat.length(out)).toBeCloseTo(1);
    // shortest-path branch
    quat.set(b, 0, 0, 0, -1);
    quat.nlerp(out, a, b, 0.5);
    expect(quat.length(out)).toBeCloseTo(1);
  });
});
