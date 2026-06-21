import { afterEach, describe, expect, it } from 'vitest';

import { decodeKtx2, encodeKtx2, setKtx2Encoder } from '../compress/ktx2.js';
import type { Atlas } from '../types.js';

afterEach(() => {
  setKtx2Encoder(null);
});

describe('ktx2 passthrough wrapper', () => {
  it('round-trips raw RGBA8 atlas data through encode → decode', async () => {
    const w = 4;
    const h = 2;
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < rgba.length; i++) rgba[i] = i & 0xff;

    const atlas: Atlas = {
      width: w,
      height: h,
      format: 'rgba8',
      data: rgba,
      rects: [],
    };
    const encoded = await encodeKtx2(atlas);
    expect(encoded.byteLength).toBeGreaterThan(rgba.byteLength);

    const decoded = await decodeKtx2(encoded);
    expect(decoded.width).toBe(w);
    expect(decoded.height).toBe(h);
    expect(Array.from(decoded.rgba)).toEqual(Array.from(rgba));
  });

  it('returns ktx2 payload unchanged if already encoded', async () => {
    const payload = new Uint8Array([10, 20, 30]);
    const atlas: Atlas = {
      width: 1,
      height: 1,
      format: 'ktx2',
      data: payload,
      rects: [],
    };
    const out = await encodeKtx2(atlas);
    expect(out).toBe(payload);
  });

  it('rejects payloads with bad magic', async () => {
    await expect(decodeKtx2(new Uint8Array(24))).rejects.toThrow(/magic/i);
  });

  it('uses a registered encoder when available', async () => {
    let captured: { w: number; h: number; bytes: number } | null = null;
    setKtx2Encoder({
      encode: async (rgba, width, height) => {
        captured = { w: width, h: height, bytes: rgba.byteLength };
        return new Uint8Array([0xaa, 0xbb]);
      },
    });
    const atlas: Atlas = {
      width: 2,
      height: 2,
      format: 'rgba8',
      data: new Uint8Array(2 * 2 * 4),
      rects: [],
    };
    const out = await encodeKtx2(atlas);
    expect(out).toEqual(new Uint8Array([0xaa, 0xbb]));
    expect(captured).toEqual({ w: 2, h: 2, bytes: 16 });
  });
});
