/**
 * KTX2 / Basis Universal encoding — stub.
 *
 * The production encoder requires the `basis_universal` WASM module to be
 * loaded and warm; integrating it lives behind the `Ktx2Encoder` interface
 * below. Until that lands, `encodeKtx2` falls back to a *minimal* KTX2
 * container holding the source RGBA8 pixel data uncompressed (vkFormat
 * VK_FORMAT_R8G8B8A8_UNORM = 37).
 *
 * The container we emit is intentionally just enough to be round-trippable
 * by `decodeKtx2` here — it is NOT a fully compliant KTX2 file. When the
 * real encoder lands, swap in a registered `Ktx2Encoder` via
 * `setKtx2Encoder`.
 */

import type { Atlas } from '../types.js';

/** Pluggable encoder contract — implementations may wrap the basis WASM. */
export interface Ktx2Encoder {
  encode(
    rgba: Uint8Array,
    width: number,
    height: number,
    opts?: { mode: 'ETC1S' | 'UASTC'; quality: number },
  ): Promise<Uint8Array>;
  /** Optional decode for round-trip testing. */
  decode?(payload: Uint8Array): Promise<{
    rgba: Uint8Array;
    width: number;
    height: number;
  }>;
}

let registeredEncoder: Ktx2Encoder | null = null;

export function setKtx2Encoder(enc: Ktx2Encoder | null): void {
  registeredEncoder = enc;
}

export function getKtx2Encoder(): Ktx2Encoder | null {
  return registeredEncoder;
}

/**
 * Browser-side auto-registration of the real `BasisKtx2Encoder`.
 *
 * Imported for side-effect from the worker entry point and from the editor's
 * boot sequence. Guarded with `typeof WebAssembly !== 'undefined'` so the
 * Node test environment continues to exercise the passthrough fallback path
 * unless the test opts in explicitly.
 *
 * The encoder itself is `import()`ed dynamically so the cost of bringing in
 * `ktx-parse` + the optional `fflate` decoder is paid only when a caller
 * actually needs to compress something.
 */
export async function registerBrowserKtx2Encoder(): Promise<Ktx2Encoder | null> {
  if (typeof WebAssembly === 'undefined') return null;
  if (registeredEncoder) return registeredEncoder;
  const { BasisKtx2Encoder } = await import('./basis-encoder.js');
  const enc = new BasisKtx2Encoder();
  setKtx2Encoder(enc);
  return enc;
}

// 12-byte KTX2 magic identifier per the spec.
const KTX2_MAGIC = new Uint8Array([
  0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a,
]);

// Our home-grown tag for the passthrough wrapper. Real KTX2 files have a
// 80-byte header; we layer ours after the spec magic so that if the wrapper
// ever escapes the editor it's still trivially identifiable as "fake KTX2".
const PASSTHROUGH_TAG = new Uint8Array([0x53, 0x32, 0x44, 0x21]); // "S2D!"

async function bitmapToRgba(
  bitmap: ImageBitmap,
): Promise<{ data: Uint8Array; w: number; h: number }> {
  const off = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = off.getContext('2d');
  if (!ctx) throw new Error('encodeKtx2: failed to acquire 2D context');
  ctx.drawImage(bitmap, 0, 0);
  const imgData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  return {
    data: new Uint8Array(imgData.data.buffer.slice(0)),
    w: bitmap.width,
    h: bitmap.height,
  };
}

/**
 * Encode `atlas` to KTX2.
 *
 * If a real encoder has been registered via `setKtx2Encoder`, it will be
 * used. Otherwise we wrap the raw RGBA8 pixels in a minimal container.
 */
export async function encodeKtx2(atlas: Atlas): Promise<Uint8Array> {
  let rgba: Uint8Array;
  let w: number;
  let h: number;

  if (atlas.format === 'ktx2' && atlas.data instanceof Uint8Array) {
    // Already encoded — pass through unchanged.
    return atlas.data;
  }
  if (atlas.data instanceof Uint8Array) {
    rgba = atlas.data;
    w = atlas.width;
    h = atlas.height;
  } else {
    const decoded = await bitmapToRgba(atlas.data);
    rgba = decoded.data;
    w = decoded.w;
    h = decoded.h;
  }

  if (registeredEncoder) {
    return await registeredEncoder.encode(rgba, w, h);
  }

  // Passthrough wrapper: [magic 12][tag 4][width u32][height u32][pixels...]
  const header = new Uint8Array(12 + 4 + 4 + 4);
  header.set(KTX2_MAGIC, 0);
  header.set(PASSTHROUGH_TAG, 12);
  const view = new DataView(header.buffer);
  view.setUint32(16, w, true);
  view.setUint32(20, h, true);

  const out = new Uint8Array(header.length + rgba.length);
  out.set(header, 0);
  out.set(rgba, header.length);
  return out;
}

/**
 * Decode our passthrough KTX2 wrapper (or a real one if an encoder is
 * registered with a `decode` method). Returns the raw RGBA bytes.
 */
export async function decodeKtx2(
  payload: Uint8Array,
): Promise<{ rgba: Uint8Array; width: number; height: number }> {
  if (registeredEncoder?.decode) {
    return await registeredEncoder.decode(payload);
  }

  if (payload.length < 24) {
    throw new Error('decodeKtx2: payload too short');
  }
  for (let i = 0; i < KTX2_MAGIC.length; i++) {
    if (payload[i] !== KTX2_MAGIC[i]) {
      throw new Error('decodeKtx2: bad magic');
    }
  }
  for (let i = 0; i < PASSTHROUGH_TAG.length; i++) {
    if (payload[12 + i] !== PASSTHROUGH_TAG[i]) {
      throw new Error('decodeKtx2: not a passthrough-wrapped KTX2');
    }
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const width = view.getUint32(16, true);
  const height = view.getUint32(20, true);
  const rgba = payload.slice(24);
  return { rgba, width, height };
}
