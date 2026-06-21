import { describe, expect, it } from 'vitest';
import * as mat3 from '../mat3.js';
import * as vec2 from '../vec2.js';

describe('mat3', () => {
  it('create / identity / copy', () => {
    const m = mat3.create();
    expect(m.length).toBe(9);
    expect(Array.from(m)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);

    const dest = mat3.create();
    // Mutate dest, then identity should restore.
    dest[0] = 7;
    mat3.identity(dest);
    expect(Array.from(dest)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);

    const cp = mat3.create();
    mat3.copy(cp, m);
    expect(Array.from(cp)).toEqual(Array.from(m));
  });

  it('fromTRS pure translation / pure rotation / pure scale', () => {
    const out = mat3.create();

    // Pure translation
    mat3.fromTRS(out, 5, 7, 0, 1, 1);
    expect(out[6]).toBe(5);
    expect(out[7]).toBe(7);
    const p = vec2.create();
    mat3.transformVec2(p, vec2.create(1, 2), out);
    expect(Array.from(p)).toEqual([6, 9]);

    // 90 degree rotation
    mat3.fromTRS(out, 0, 0, Math.PI / 2, 1, 1);
    mat3.transformVec2(p, vec2.create(1, 0), out);
    expect(p[0]).toBeCloseTo(0);
    expect(p[1]).toBeCloseTo(1);

    // Scale
    mat3.fromTRS(out, 0, 0, 0, 2, 3);
    mat3.transformVec2(p, vec2.create(1, 1), out);
    expect(Array.from(p)).toEqual([2, 3]);
  });

  it('multiply: M * I == M and applies in expected order', () => {
    const a = mat3.create();
    mat3.fromTRS(a, 10, 0, 0, 1, 1);
    const id = mat3.create();
    const out = mat3.create();
    mat3.multiply(out, a, id);
    expect(Array.from(out)).toEqual(Array.from(a));

    // T then R: first rotate the point by R, then translate by T.
    const T = mat3.create();
    mat3.fromTRS(T, 10, 0, 0, 1, 1);
    const R = mat3.create();
    mat3.fromTRS(R, 0, 0, Math.PI / 2, 1, 1);
    const TR = mat3.create();
    mat3.multiply(TR, T, R);
    const p = vec2.create();
    mat3.transformVec2(p, vec2.create(1, 0), TR);
    expect(p[0]).toBeCloseTo(10);
    expect(p[1]).toBeCloseTo(1);
  });

  it('invert and identity round-trip', () => {
    const m = mat3.create();
    mat3.fromTRS(m, 3, -4, 0.5, 2, 0.5);
    const inv = mat3.create();
    mat3.invert(inv, m);
    const result = mat3.create();
    mat3.multiply(result, m, inv);
    for (let i = 0; i < 9; i++) {
      const expected = i === 0 || i === 4 || i === 8 ? 1 : 0;
      expect(result[i] as number).toBeCloseTo(expected, 5);
    }
  });

  it('invert of singular returns out unchanged', () => {
    const sing = new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0]) as unknown as ReturnType<
      typeof mat3.create
    >;
    const out = mat3.create();
    mat3.identity(out);
    const before = Array.from(out);
    mat3.invert(out, sing);
    expect(Array.from(out)).toEqual(before);
  });

  it('determinant of identity is 1', () => {
    expect(mat3.determinant(mat3.create())).toBeCloseTo(1);
  });

  it('translate / rotate / scale helpers compose correctly', () => {
    const m = mat3.create();
    mat3.translate(m, m, 5, 6);
    const p = vec2.create();
    mat3.transformVec2(p, vec2.create(0, 0), m);
    expect(Array.from(p)).toEqual([5, 6]);

    mat3.identity(m);
    mat3.rotate(m, m, Math.PI / 2);
    mat3.transformVec2(p, vec2.create(1, 0), m);
    expect(p[0]).toBeCloseTo(0);
    expect(p[1]).toBeCloseTo(1);

    mat3.identity(m);
    mat3.scale(m, m, 3, 4);
    mat3.transformVec2(p, vec2.create(1, 1), m);
    expect(Array.from(p)).toEqual([3, 4]);
  });

  it('transformDir2 ignores translation', () => {
    const m = mat3.create();
    mat3.fromTRS(m, 100, 200, 0, 1, 1);
    const out = vec2.create();
    mat3.transformDir2(out, vec2.create(1, 0), m);
    expect(Array.from(out)).toEqual([1, 0]);
  });
});
