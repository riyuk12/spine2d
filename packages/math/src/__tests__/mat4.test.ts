import { describe, expect, it } from 'vitest';
import * as mat3 from '../mat3.js';
import * as mat4 from '../mat4.js';

describe('mat4', () => {
  it('create / identity / copy', () => {
    const m = mat4.create();
    expect(m.length).toBe(16);
    expect(Array.from(m)).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

    const c = mat4.create();
    mat4.copy(c, m);
    expect(Array.from(c)).toEqual(Array.from(m));

    c[0] = 9;
    mat4.identity(c);
    expect(c[0]).toBe(1);
  });

  it('multiply: I * M == M', () => {
    const a = mat4.create();
    const b = mat4.create();
    // make b non-identity
    for (let i = 0; i < 16; i++) b[i] = i + 1;
    const out = mat4.create();
    mat4.multiply(out, a, b);
    expect(Array.from(out)).toEqual(Array.from(b));
  });

  it('invert and identity round-trip', () => {
    const m = mat4.create();
    // build from a 2D affine to keep it well-conditioned
    const aff = mat3.create();
    mat3.fromTRS(aff, 3, -4, 0.5, 2, 0.5);
    mat4.fromMat3(m, aff);
    const inv = mat4.create();
    mat4.invert(inv, m);
    const product = mat4.create();
    mat4.multiply(product, m, inv);
    for (let i = 0; i < 16; i++) {
      const expected = i % 5 === 0 ? 1 : 0;
      expect(product[i] as number).toBeCloseTo(expected, 5);
    }
  });

  it('invert of zero matrix is a no-op', () => {
    const zero = new Float32Array(16) as unknown as ReturnType<typeof mat4.create>;
    const out = mat4.create();
    const before = Array.from(out);
    mat4.invert(out, zero);
    expect(Array.from(out)).toEqual(before);
  });

  it('orthographic maps corners to clip space (WebGPU [0,1] z)', () => {
    const m = mat4.create();
    mat4.orthographic(m, -1, 1, -1, 1, 0, 1);
    // Point at (1, 1, 0) in world -> (1, 1, 0) clip (top-right near)
    const w = 1;
    const x = (m[0] as number) * 1 + (m[4] as number) * 1 + (m[8] as number) * 0 + (m[12] as number) * w;
    const y = (m[1] as number) * 1 + (m[5] as number) * 1 + (m[9] as number) * 0 + (m[13] as number) * w;
    const z = (m[2] as number) * 1 + (m[6] as number) * 1 + (m[10] as number) * 0 + (m[14] as number) * w;
    expect(x).toBeCloseTo(1);
    expect(y).toBeCloseTo(1);
    expect(z).toBeCloseTo(0);

    // Point at (-1,-1, 1) -> (-1,-1, 1)
    const x2 = (m[0] as number) * -1 + (m[4] as number) * -1 + (m[8] as number) * 1 + (m[12] as number) * w;
    const y2 = (m[1] as number) * -1 + (m[5] as number) * -1 + (m[9] as number) * 1 + (m[13] as number) * w;
    const z2 = (m[2] as number) * -1 + (m[6] as number) * -1 + (m[10] as number) * 1 + (m[14] as number) * w;
    expect(x2).toBeCloseTo(-1);
    expect(y2).toBeCloseTo(-1);
    expect(z2).toBeCloseTo(1);
  });

  it('fromMat3 promotes 2D affine into a 4x4', () => {
    const aff = mat3.create();
    mat3.fromTRS(aff, 10, 20, Math.PI / 4, 2, 3);
    const m4 = mat4.create();
    mat4.fromMat3(m4, aff);
    // Translation column
    expect(m4[12]).toBeCloseTo(10);
    expect(m4[13]).toBeCloseTo(20);
    // Z identity
    expect(m4[10]).toBe(1);
    expect(m4[15]).toBe(1);
    // Upper-left 2x2 matches aff
    expect(m4[0]).toBeCloseTo(aff[0] as number);
    expect(m4[1]).toBeCloseTo(aff[1] as number);
    expect(m4[4]).toBeCloseTo(aff[3] as number);
    expect(m4[5]).toBeCloseTo(aff[4] as number);
  });
});
