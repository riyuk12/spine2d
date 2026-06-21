import { describe, expect, it } from 'vitest';
import * as aabb from '../aabb.js';
import * as vec2 from '../vec2.js';

describe('aabb', () => {
  it('create / reset starts empty', () => {
    const a = aabb.create();
    expect(aabb.isEmpty(a)).toBe(true);
    aabb.set(a, 0, 0, 1, 1);
    aabb.reset(a);
    expect(aabb.isEmpty(a)).toBe(true);
  });

  it('expand / fromPoints', () => {
    const a = aabb.create();
    aabb.expand(a, vec2.create(1, 2));
    aabb.expand(a, vec2.create(-1, 5));
    aabb.expand(a, vec2.create(3, 0));
    expect(Array.from(a.min)).toEqual([-1, 0]);
    expect(Array.from(a.max)).toEqual([3, 5]);

    const b = aabb.create();
    aabb.fromPoints(b, [0, 0, 4, 6, -2, 3]);
    expect(Array.from(b.min)).toEqual([-2, 0]);
    expect(Array.from(b.max)).toEqual([4, 6]);

    // empty input -> stays empty (infinities)
    aabb.fromPoints(b, []);
    expect(aabb.isEmpty(b)).toBe(true);
  });

  it('expandAABB merges two boxes', () => {
    const a = aabb.create();
    aabb.set(a, 0, 0, 1, 1);
    const b = aabb.create();
    aabb.set(b, 2, 2, 3, 4);
    aabb.expandAABB(a, b);
    expect(Array.from(a.min)).toEqual([0, 0]);
    expect(Array.from(a.max)).toEqual([3, 4]);
  });

  it('contains point / aabb', () => {
    const a = aabb.create();
    aabb.set(a, 0, 0, 10, 10);
    expect(aabb.contains(a, vec2.create(5, 5))).toBe(true);
    expect(aabb.contains(a, vec2.create(0, 0))).toBe(true); // edge inclusive
    expect(aabb.contains(a, vec2.create(11, 5))).toBe(false);

    const inner = aabb.create();
    aabb.set(inner, 1, 1, 9, 9);
    expect(aabb.containsAABB(a, inner)).toBe(true);
    expect(aabb.containsAABB(inner, a)).toBe(false);
  });

  it('intersects', () => {
    const a = aabb.create();
    aabb.set(a, 0, 0, 5, 5);
    const b = aabb.create();
    aabb.set(b, 4, 4, 10, 10);
    expect(aabb.intersects(a, b)).toBe(true);
    aabb.set(b, 6, 6, 10, 10);
    expect(aabb.intersects(a, b)).toBe(false);
    aabb.set(b, 0, 6, 5, 10);
    expect(aabb.intersects(a, b)).toBe(false);
    aabb.set(b, 6, 0, 10, 5);
    expect(aabb.intersects(a, b)).toBe(false);
    aabb.set(b, 0, -6, 5, -1);
    expect(aabb.intersects(a, b)).toBe(false);
  });

  it('width / height / center / copy', () => {
    const a = aabb.create();
    aabb.set(a, -1, -2, 3, 4);
    expect(aabb.width(a)).toBe(4);
    expect(aabb.height(a)).toBe(6);
    const c = vec2.create();
    aabb.center(c, a);
    expect(Array.from(c)).toEqual([1, 1]);

    const cp = aabb.create();
    aabb.copy(cp, a);
    expect(Array.from(cp.min)).toEqual(Array.from(a.min));
    expect(Array.from(cp.max)).toEqual(Array.from(a.max));
  });
});
