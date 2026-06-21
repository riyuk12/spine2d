import { describe, expect, it } from 'vitest';
import * as vec3 from '../vec3.js';

describe('vec3', () => {
  it('create / set / copy', () => {
    const v = vec3.create(1, 2, 3);
    expect(v.length).toBe(3);
    expect(Array.from(v)).toEqual([1, 2, 3]);
    const d = vec3.create();
    vec3.set(d, 4, 5, 6);
    expect(Array.from(d)).toEqual([4, 5, 6]);
    const c = vec3.create();
    vec3.copy(c, v);
    expect(Array.from(c)).toEqual([1, 2, 3]);
  });

  it('add / sub / mul / scale / negate / zero', () => {
    const out = vec3.create();
    const a = vec3.create(1, 2, 3);
    const b = vec3.create(4, 5, 6);
    vec3.add(out, a, b);
    expect(Array.from(out)).toEqual([5, 7, 9]);
    vec3.sub(out, b, a);
    expect(Array.from(out)).toEqual([3, 3, 3]);
    vec3.mul(out, a, b);
    expect(Array.from(out)).toEqual([4, 10, 18]);
    vec3.scale(out, a, 2);
    expect(Array.from(out)).toEqual([2, 4, 6]);
    vec3.negate(out, a);
    expect(Array.from(out)).toEqual([-1, -2, -3]);
    vec3.zero(out);
    expect(Array.from(out)).toEqual([0, 0, 0]);
  });

  it('dot / cross', () => {
    const a = vec3.create(1, 0, 0);
    const b = vec3.create(0, 1, 0);
    expect(vec3.dot(a, b)).toBe(0);
    const out = vec3.create();
    vec3.cross(out, a, b);
    expect(Array.from(out)).toEqual([0, 0, 1]);
    // self-cross is zero
    vec3.cross(out, a, a);
    expect(Array.from(out)).toEqual([0, 0, 0]);
  });

  it('length / lengthSquared / distance', () => {
    const a = vec3.create(1, 2, 2);
    expect(vec3.length(a)).toBe(3);
    expect(vec3.lengthSquared(a)).toBe(9);
    expect(vec3.distance(vec3.create(0, 0, 0), a)).toBe(3);
  });

  it('normalize zero-vector safety', () => {
    const out = vec3.create();
    vec3.normalize(out, vec3.create(0, 0, 0));
    expect(Array.from(out)).toEqual([0, 0, 0]);
    vec3.normalize(out, vec3.create(1, 2, 2));
    expect(vec3.length(out)).toBeCloseTo(1);
  });

  it('lerp / equals', () => {
    const out = vec3.create();
    vec3.lerp(out, vec3.create(0, 0, 0), vec3.create(2, 4, 6), 0.5);
    expect(Array.from(out)).toEqual([1, 2, 3]);
    expect(vec3.equals(out, vec3.create(1, 2, 3))).toBe(true);
    expect(vec3.equals(out, vec3.create(1, 2, 4))).toBe(false);
  });
});
