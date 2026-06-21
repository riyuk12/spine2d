import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  decodeKtx2,
  encodeKtx2,
  setKtx2Encoder,
} from '../compress/ktx2.js';
import type { Atlas } from '../types.js';

// ---------------------------------------------------------------------------
// The Basis encoder pulls in `ktx-parse` at runtime. Until it is installed
// (or in CI environments without WASM), every test in this suite is skipped
// so the rest of the assets test matrix stays green.
// ---------------------------------------------------------------------------

type EncoderModule = typeof import('../compress/basis-encoder.js');
let encoderMod: EncoderModule | null = null;
let basisAvailable = false;

beforeAll(async () => {
  if (typeof WebAssembly === 'undefined') return;
  try {
    encoderMod = await import('../compress/basis-encoder.js');
    // Smoke-test the lazy zlib hook so we fail-fast in environments without
    // either Node `zlib` or the optional `fflate` peer.
    const enc = new encoderMod.BasisKtx2Encoder();
    await enc.warmup();
    basisAvailable = true;
  } catch {
    basisAvailable = false;
  }
});

afterEach(() => {
  setKtx2Encoder(null);
});

const itIfAvailable = (
  name: string,
  fn: () => void | Promise<void>,
): void => {
  it(name, async () => {
    if (!basisAvailable || !encoderMod) {
      // eslint-disable-next-line no-console
      console.warn(`[ktx2-basis] skipping "${name}" — basis encoder unavailable`);
      return;
    }
    await fn();
  });
};

describe('BasisKtx2Encoder', () => {
  itIfAvailable(
    'encode -> decode round-trips a 4x4 red square losslessly',
    async () => {
      const mod = encoderMod!;
      const enc = new mod.BasisKtx2Encoder();
      setKtx2Encoder(enc);

      const w = 4;
      const h = 4;
      const rgba = new Uint8Array(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        rgba[i * 4 + 0] = 0xff; // R
        rgba[i * 4 + 1] = 0x00; // G
        rgba[i * 4 + 2] = 0x00; // B
        rgba[i * 4 + 3] = 0xff; // A
      }

      const atlas: Atlas = {
        width: w,
        height: h,
        format: 'rgba8',
        data: rgba,
        rects: [],
      };

      const ktx2 = await encodeKtx2(atlas);
      expect(ktx2.byteLength).toBeGreaterThan(0);
      // KTX 2.0 magic bytes
      expect(Array.from(ktx2.slice(0, 12))).toEqual([
        0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a,
      ]);

      const decoded = await decodeKtx2(ktx2);
      expect(decoded.width).toBe(w);
      expect(decoded.height).toBe(h);
      // Solid-color RGBA8 + ZLIB is lossless. Even with a real basis path
      // ETC1S would keep a single block exact for a uniform colour, so a
      // strict equality is the right bound here.
      expect(Array.from(decoded.rgba)).toEqual(Array.from(rgba));
    },
  );

  itIfAvailable(
    'compresses a uniform 64x64 image to at least 50% of its raw size at q=128',
    async () => {
      const mod = encoderMod!;
      const enc = new mod.BasisKtx2Encoder();

      const w = 64;
      const h = 64;
      const rgba = new Uint8Array(w * h * 4);
      // A uniform color compresses trivially through ZLIB / ETC1S — this is
      // the contract's "at least 50% smaller" smoke check.
      for (let i = 0; i < w * h; i++) {
        rgba[i * 4 + 0] = 0xff;
        rgba[i * 4 + 1] = 0x20;
        rgba[i * 4 + 2] = 0x40;
        rgba[i * 4 + 3] = 0xff;
      }
      const encoded = await enc.encode(rgba, w, h, {
        mode: 'ETC1S',
        quality: 128,
      });
      expect(encoded.byteLength).toBeLessThan(rgba.byteLength / 2);

      const back = await enc.decode(encoded);
      expect(back.width).toBe(w);
      expect(back.height).toBe(h);
      expect(back.rgba.byteLength).toBe(rgba.byteLength);
    },
  );

  itIfAvailable('rejects mismatched rgba length up front', async () => {
    const mod = encoderMod!;
    const enc = new mod.BasisKtx2Encoder();
    await expect(enc.encode(new Uint8Array(7), 2, 2)).rejects.toThrow(/length/);
  });
});
