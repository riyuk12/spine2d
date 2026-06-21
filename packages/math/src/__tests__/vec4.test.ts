import { describe, expect, it } from 'vitest';
import * as vec4 from '../vec4.js';

describe('vec4', () => {
  it('create / set / copy', () => {
    const v = vec4.create(1, 2, 3, 4);
    expect(v.length).toBe(4);
    expect(Array.from(v)).toEqual([1, 2, 3, 4]);
    const d = vec4.create();
    vec4.set(d, 5, 6, 7, 8);
    expect(Array.from(d)).toEqual([5, 6, 7, 8]);
    const c = vec4.create();
    vec4.copy(c, v);
    expect(Array.from(c)).toEqual([1, 2, 3, 4]);
  });

  it('add / sub / mul / scale / negate / zero', () => {
    const out = vec4.create();
    const a = vec4.create(1, 2, 3, 4);
    const b = vec4.create(5, 6, 7, 8);
    vec4.add(out, a, b);
    expect(Array.from(out)).toEqual([6, 8, 10, 12]);
    vec4.sub(out, b, a);
    expect(Array.from(out)).toEqual([4, 4, 4, 4]);
    vec4.mul(out, a, b);
    expect(Array.from(out)).toEqual([5, 12, 21, 32]);
    vec4.scale(out, a, 2);
    expect(Array.from(out)).toEqual([2, 4, 6, 8]);
    vec4.negate(out, a);
    expect(Array.from(out)).toEqual([-1, -2, -3, -4]);
    vec4.zero(out);
    expect(Array.from(out)).toEqual([0, 0, 0, 0]);
  });

  it('dot / length / distance', () => {
    const a = vec4.create(1, 2, 3, 4);
    const b = vec4.create(1, 0, 0, 0);
    expect(vec4.dot(a, b)).toBe(1);
    expect(vec4.length(vec4.create(1, 1, 1, 1))).toBeCloseTo(2);
    expect(vec4.lengthSquared(vec4.create(1, 1, 1, 1))).toBe(4);
    expect(vec4.distance(vec4.create(0, 0, 0, 0), vec4.create(1, 1, 1, 1))).toBeCloseTo(2);
  });

  it('normalize zero-vector safety', () => {
    const out = vec4.create();
    vec4.normalize(out, vec4.create(0, 0, 0, 0));
    expect(Array.from(out)).toEqual([0, 0, 0, 0]);
    vec4.normalize(out, vec4.create(1, 1, 1, 1));
    expect(vec4.length(out)).toBeCloseTo(1);
  });

  it('lerp / equals', () => {
    const out = vec4.create();
    vec4.lerp(out, vec4.create(0, 0, 0, 0), vec4.create(2, 4, 6, 8), 0.5);
    expect(Array.from(out)).toEqual([1, 2, 3, 4]);
    expect(vec4.equals(out, vec4.create(1, 2, 3, 4))).toBe(true);
    expect(vec4.equals(out, vec4.create(1, 2, 3, 5))).toBe(false);
  });
});
