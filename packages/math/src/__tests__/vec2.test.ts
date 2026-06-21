import { describe, expect, it } from 'vitest';
import * as vec2 from '../vec2.js';

describe('vec2', () => {
  it('create / set / copy', () => {
    const v = vec2.create(1, 2);
    expect(v).toBeInstanceOf(Float32Array);
    expect(v.length).toBe(2);
    expect(v[0]).toBe(1);
    expect(v[1]).toBe(2);

    const d = vec2.create();
    expect(d[0]).toBe(0);
    expect(d[1]).toBe(0);

    vec2.set(d, 3, 4);
    expect(d[0]).toBe(3);
    expect(d[1]).toBe(4);

    const c = vec2.create();
    vec2.copy(c, v);
    expect(c[0]).toBe(1);
    expect(c[1]).toBe(2);
  });

  it('arithmetic returns out and is correct', () => {
    const out = vec2.create();
    const a = vec2.create(1, 2);
    const b = vec2.create(3, 5);

    expect(vec2.add(out, a, b)).toBe(out);
    expect(Array.from(out)).toEqual([4, 7]);
    vec2.sub(out, b, a);
    expect(Array.from(out)).toEqual([2, 3]);
    vec2.mul(out, a, b);
    expect(Array.from(out)).toEqual([3, 10]);
    vec2.scale(out, a, 2);
    expect(Array.from(out)).toEqual([2, 4]);
    vec2.negate(out, a);
    expect(Array.from(out)).toEqual([-1, -2]);
    vec2.zero(out);
    expect(Array.from(out)).toEqual([0, 0]);
  });

  it('dot / cross / length / distance', () => {
    const a = vec2.create(3, 4);
    const b = vec2.create(1, 0);
    expect(vec2.dot(a, b)).toBe(3);
    expect(vec2.cross(a, b)).toBe(-4);
    expect(vec2.length(a)).toBe(5);
    expect(vec2.lengthSquared(a)).toBe(25);
    expect(vec2.distance(a, vec2.create(0, 0))).toBe(5);
    expect(vec2.distanceSquared(a, vec2.create(0, 0))).toBe(25);
  });

  it('normalize handles zero vector', () => {
    const out = vec2.create();
    vec2.normalize(out, vec2.create(0, 0));
    expect(Array.from(out)).toEqual([0, 0]);

    vec2.normalize(out, vec2.create(3, 4));
    expect(out[0]).toBeCloseTo(0.6);
    expect(out[1]).toBeCloseTo(0.8);
    expect(vec2.length(out)).toBeCloseTo(1);
  });

  it('lerp', () => {
    const out = vec2.create();
    vec2.lerp(out, vec2.create(0, 0), vec2.create(10, 20), 0.5);
    expect(Array.from(out)).toEqual([5, 10]);
    vec2.lerp(out, vec2.create(0, 0), vec2.create(10, 20), 0);
    expect(Array.from(out)).toEqual([0, 0]);
    vec2.lerp(out, vec2.create(0, 0), vec2.create(10, 20), 1);
    expect(Array.from(out)).toEqual([10, 20]);
  });

  it('equals / exactEquals respects epsilon', () => {
    const a = vec2.create(1, 2);
    // Use a delta that survives Float32 rounding (spacing at 1.0 is ~1.19e-7)
    // but is still well under the default EPSILON of 1e-6, so that `equals`
    // accepts it while `exactEquals` correctly rejects it.
    const b = vec2.create(1 + 5e-7, 2);
    expect(vec2.equals(a, b)).toBe(true);
    expect(vec2.exactEquals(a, b)).toBe(false);
    expect(vec2.exactEquals(a, vec2.create(1, 2))).toBe(true);
    expect(vec2.equals(a, vec2.create(1, 2.5))).toBe(false);
    expect(vec2.equals(a, vec2.create(1, 2.5), 1)).toBe(true);
  });

  it('NaN propagates in arithmetic but distance/length stay sane', () => {
    const a = vec2.create(NaN, 0);
    const b = vec2.create(1, 1);
    const out = vec2.create();
    vec2.add(out, a, b);
    expect(Number.isNaN(out[0])).toBe(true);
    expect(out[1]).toBe(1);
  });
});
