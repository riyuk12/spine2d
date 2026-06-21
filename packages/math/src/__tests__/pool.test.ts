import { afterEach, describe, expect, it } from 'vitest';
import {
  acquireF32,
  releaseF32,
  acquireF64,
  releaseF64,
  acquireI16,
  releaseI16,
  acquireU16,
  releaseU16,
  acquireU8,
  releaseU8,
  acquireI8,
  releaseI8,
  release,
  clearAll,
  stats,
} from '../pool.js';

describe('pool', () => {
  afterEach(() => clearAll());

  it('acquire returns a typed array of requested size, zeroed', () => {
    const a = acquireF32(8);
    expect(a).toBeInstanceOf(Float32Array);
    expect(a.length).toBe(8);
    for (let i = 0; i < a.length; i++) expect(a[i]).toBe(0);
  });

  it('release / re-acquire reuses the same buffer (zeroed)', () => {
    const a = acquireF32(16);
    a[0] = 42;
    a[15] = 7;
    releaseF32(a);
    const b = acquireF32(16);
    // Same underlying buffer, but cleared
    expect(b).toBe(a);
    expect(b[0]).toBe(0);
    expect(b[15]).toBe(0);
  });

  it('different sizes go in different buckets', () => {
    const a = acquireF32(4);
    const b = acquireF32(8);
    releaseF32(a);
    releaseF32(b);
    const s = stats().f32;
    expect(s[4]).toBe(1);
    expect(s[8]).toBe(1);
  });

  it('polymorphic release dispatches by constructor', () => {
    const f32 = acquireF32(4);
    const u8 = acquireU8(4);
    const i16 = acquireI16(4);
    release(f32);
    release(u8);
    release(i16);
    const s = stats();
    expect(s.f32[4]).toBe(1);
    expect(s.u8[4]).toBe(1);
    expect(s.i16[4]).toBe(1);
  });

  it('polymorphic release ignores unrelated typed arrays', () => {
    release(new Uint32Array(4));
    const s = stats();
    expect(Object.keys(s.f32).length).toBe(0);
  });

  it('all typed-array helpers work', () => {
    const f64 = acquireF64(2);
    expect(f64).toBeInstanceOf(Float64Array);
    releaseF64(f64);

    const i16 = acquireI16(2);
    expect(i16).toBeInstanceOf(Int16Array);
    releaseI16(i16);

    const u16 = acquireU16(2);
    expect(u16).toBeInstanceOf(Uint16Array);
    releaseU16(u16);

    const u8 = acquireU8(2);
    expect(u8).toBeInstanceOf(Uint8Array);
    releaseU8(u8);

    const i8 = acquireI8(2);
    expect(i8).toBeInstanceOf(Int8Array);
    releaseI8(i8);

    const s = stats();
    expect(s.f64[2]).toBe(1);
    expect(s.i16[2]).toBe(1);
    expect(s.u16[2]).toBe(1);
    expect(s.u8[2]).toBe(1);
    expect(s.i8[2]).toBe(1);
  });

  it('bucket capacity caps the free list at 32', () => {
    const arrs: Float32Array[] = [];
    for (let i = 0; i < 64; i++) arrs.push(acquireF32(2));
    for (const a of arrs) releaseF32(a);
    const s = stats().f32;
    expect(s[2]).toBe(32);
  });

  it('clearAll empties every bucket', () => {
    releaseF32(acquireF32(1));
    releaseU8(acquireU8(1));
    clearAll();
    const s = stats();
    expect(Object.keys(s.f32).length).toBe(0);
    expect(Object.keys(s.u8).length).toBe(0);
  });
});
