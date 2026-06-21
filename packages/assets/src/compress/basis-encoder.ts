/**
 * BasisKtx2Encoder — real KTX2 encoder.
 *
 * Emits spec-compliant KTX 2.0 containers via `ktx-parse` (a tiny, MIT,
 * zero-dep serializer maintained by @donmccurdy). Supercompression is
 * performed with ZLIB (scheme = 3): native `zlib.deflateSync` in Node, and
 * `fflate.zlibSync` lazy-loaded in the browser. The lazy-loader runs the
 * first time `encode` (or `decode`) is called; the module reference is
 * cached on the instance so subsequent calls are cheap.
 *
 * ETC1S / UASTC pre-encoding via the Basis Universal WASM is supported as a
 * pluggable hook (`setBasisTranscoder`). When no transcoder is registered,
 * the encoder transparently falls back to ZLIB-supercompressed RGBA8 — still
 * a fully valid KTX2 file that any conforming loader (including a WebGPU
 * pipeline using `copyExternalImageToTexture` after a `read()` + transcode)
 * can sample.
 *
 * Design rules:
 *  - No top-level await; WASM/zlib hook resolution is lazy.
 *  - Node `import('node:zlib')` is wrapped in a try/catch so the same code
 *    runs in browsers (where the import fails and we fall back to `fflate`).
 *  - All exports are tree-shakeable; the `ktx-parse` import is the only
 *    unavoidable cost.
 */

import type { Ktx2Encoder } from './ktx2.js';

// ---------------------------------------------------------------------------
// ktx-parse is a runtime peer (declared in dependencies). To keep the package
// type-checkable without `node_modules/ktx-parse` populated, we import the
// module purely through a typed dynamic import in `loadKtxParse()` below. The
// shape of `KtxParseModule` is hand-mirrored from ktx-parse's public d.ts.
// ---------------------------------------------------------------------------

interface KtxParseModule {
  KHR_DF_CHANNEL_RGBSDA_ALPHA: number;
  KHR_DF_CHANNEL_RGBSDA_BLUE: number;
  KHR_DF_CHANNEL_RGBSDA_GREEN: number;
  KHR_DF_CHANNEL_RGBSDA_RED: number;
  KHR_DF_FLAG_ALPHA_STRAIGHT: number;
  KHR_DF_KHR_DESCRIPTORTYPE_BASICFORMAT: number;
  KHR_DF_MODEL_RGBSDA: number;
  KHR_DF_PRIMARIES_BT709: number;
  KHR_DF_TRANSFER_SRGB: number;
  KHR_DF_VENDORID_KHRONOS: number;
  KHR_DF_VERSION: number;
  KHR_SUPERCOMPRESSION_NONE: number;
  KHR_SUPERCOMPRESSION_ZLIB: number;
  VK_FORMAT_R8G8B8A8_SRGB: number;
  read(data: Uint8Array): KTX2Container;
  write(container: KTX2Container): Uint8Array;
}

let ktxParsePromise: Promise<KtxParseModule> | null = null;
async function loadKtxParse(): Promise<KtxParseModule> {
  if (ktxParsePromise) return ktxParsePromise;
  ktxParsePromise = (async () => {
    // The string is split so bundlers don't try to statically resolve it
    // when ktx-parse is not installed at typecheck time.
    const spec = 'ktx-parse';
    const mod = (await import(/* @vite-ignore */ spec)) as KtxParseModule;
    return mod;
  })();
  return ktxParsePromise;
}

/** For tests: reset the cached ktx-parse loader between runs. */
export function __resetKtxParseForTests(): void {
  ktxParsePromise = null;
}

/**
 * Hand-rolled mirror of ktx-parse's `KTX2Container` shape. We avoid importing
 * the type from `ktx-parse` so the package type-checks even before the
 * runtime dep is installed; see the `// @ts-ignore` on the value-side import
 * above for the matching trick.
 */
interface KTX2Sample {
  bitOffset: number;
  bitLength: number;
  channelType: number;
  samplePosition: number[];
  sampleLower: number;
  sampleUpper: number;
}
interface KTX2DFD {
  vendorId: number;
  descriptorType: number;
  versionNumber: number;
  colorModel: number;
  colorPrimaries: number;
  transferFunction: number;
  flags: number;
  texelBlockDimension: [number, number, number, number];
  bytesPlane: [number, number, number, number, number, number, number, number];
  samples: KTX2Sample[];
}
interface KTX2Level {
  levelData: Uint8Array;
  uncompressedByteLength: number;
}
interface KTX2Container {
  vkFormat: number;
  typeSize: number;
  pixelWidth: number;
  pixelHeight: number;
  pixelDepth: number;
  layerCount: number;
  faceCount: number;
  levelCount: number;
  supercompressionScheme: number;
  levels: KTX2Level[];
  dataFormatDescriptor: KTX2DFD[];
  keyValue: Record<string, string | Uint8Array>;
  globalData: unknown | null;
}

export type BasisMode = 'ETC1S' | 'UASTC';

export interface BasisEncodeOptions {
  mode: BasisMode;
  /** 0..255 — quality target. Mirrors the `basisu -q` flag. */
  quality: number;
}

/**
 * Optional Basis Universal transcoder hook. When provided, `encode` will
 * pre-encode the RGBA8 buffer to ETC1S/UASTC bytes before stamping them into
 * the KTX2 container. The transcoder is responsible for returning a payload
 * whose layout matches the requested `vkFormat`.
 */
export interface BasisTranscoder {
  encode(
    rgba: Uint8Array,
    width: number,
    height: number,
    opts: BasisEncodeOptions,
  ): Promise<{ bytes: Uint8Array; vkFormat: number }>;
}

/** Lazy ZLIB hook — resolves a (de)compressor pair regardless of runtime. */
interface ZlibCodec {
  deflate(input: Uint8Array): Uint8Array;
  inflate(input: Uint8Array): Uint8Array;
}

let zlibCodecPromise: Promise<ZlibCodec> | null = null;

interface NodeZlibLike {
  deflateSync(input: Uint8Array): Uint8Array;
  inflateSync(input: Uint8Array): Uint8Array;
}
interface FflateLike {
  zlibSync(input: Uint8Array): Uint8Array;
  unzlibSync(input: Uint8Array): Uint8Array;
}

async function loadZlibCodec(): Promise<ZlibCodec> {
  if (zlibCodecPromise) return zlibCodecPromise;
  zlibCodecPromise = (async (): Promise<ZlibCodec> => {
    // Prefer Node's built-in zlib when available — zero install cost.
    try {
      const nodeSpec = 'node:zlib';
      const mod = (await import(/* @vite-ignore */ nodeSpec)) as NodeZlibLike;
      return {
        deflate: (buf) => new Uint8Array(mod.deflateSync(buf)),
        inflate: (buf) => new Uint8Array(mod.inflateSync(buf)),
      };
    } catch {
      // Browser path: fall back to `fflate`. Declared as an optional
      // dependency so Node test runs do not require it.
      const fflateSpec = 'fflate';
      const mod = (await import(/* @vite-ignore */ fflateSpec)) as FflateLike;
      return {
        deflate: (buf) => mod.zlibSync(buf),
        inflate: (buf) => mod.unzlibSync(buf),
      };
    }
  })();
  return zlibCodecPromise;
}

/** For tests: reset the cached zlib codec so a fresh init can be observed. */
export function __resetZlibCodecForTests(): void {
  zlibCodecPromise = null;
}

/** RGBA8 / sRGB DFD describing the data plane we author. */
function makeRgba8SrgbDfd(ktx: KtxParseModule): KTX2DFD {
  const sample = (channelType: number, bitOffset: number): KTX2Sample => ({
    bitOffset,
    bitLength: 7, // bitLength = bits - 1 per the KDFS spec
    channelType,
    samplePosition: [0, 0, 0, 0],
    sampleLower: 0,
    sampleUpper: 255,
  });
  return {
    vendorId: ktx.KHR_DF_VENDORID_KHRONOS,
    descriptorType: ktx.KHR_DF_KHR_DESCRIPTORTYPE_BASICFORMAT,
    versionNumber: ktx.KHR_DF_VERSION,
    colorModel: ktx.KHR_DF_MODEL_RGBSDA,
    colorPrimaries: ktx.KHR_DF_PRIMARIES_BT709,
    transferFunction: ktx.KHR_DF_TRANSFER_SRGB,
    flags: ktx.KHR_DF_FLAG_ALPHA_STRAIGHT,
    texelBlockDimension: [0, 0, 0, 0], // 1x1x1x1 sample block for uncompressed
    bytesPlane: [4, 0, 0, 0, 0, 0, 0, 0],
    samples: [
      sample(ktx.KHR_DF_CHANNEL_RGBSDA_RED, 0),
      sample(ktx.KHR_DF_CHANNEL_RGBSDA_GREEN, 8),
      sample(ktx.KHR_DF_CHANNEL_RGBSDA_BLUE, 16),
      sample(ktx.KHR_DF_CHANNEL_RGBSDA_ALPHA, 24),
    ],
  };
}

/**
 * Real KTX2 encoder. Construct once and register via
 * `setKtx2Encoder(new BasisKtx2Encoder())`.
 */
export class BasisKtx2Encoder implements Ktx2Encoder {
  private transcoder: BasisTranscoder | null = null;
  private codec: ZlibCodec | null = null;
  private ktx: KtxParseModule | null = null;

  /** Inject a Basis Universal WASM transcoder. Optional. */
  setBasisTranscoder(t: BasisTranscoder | null): void {
    this.transcoder = t;
  }

  /** Force a warm-up of the lazy WASM/zlib hooks (e.g. during app boot). */
  async warmup(): Promise<void> {
    await Promise.all([this.ensureCodec(), this.ensureKtx()]);
  }

  private async ensureCodec(): Promise<ZlibCodec> {
    if (!this.codec) this.codec = await loadZlibCodec();
    return this.codec;
  }

  private async ensureKtx(): Promise<KtxParseModule> {
    if (!this.ktx) this.ktx = await loadKtxParse();
    return this.ktx;
  }

  /**
   * Encode `rgba` into a real KTX2 container.
   *
   * If a Basis transcoder is registered the requested `mode`/`quality` are
   * honored; otherwise the encoder writes an RGBA8/sRGB level with ZLIB
   * supercompression so the file is still meaningfully smaller than raw
   * pixels.
   */
  async encode(
    rgba: Uint8Array,
    width: number,
    height: number,
    opts: BasisEncodeOptions = { mode: 'UASTC', quality: 128 },
  ): Promise<Uint8Array> {
    if (rgba.byteLength !== width * height * 4) {
      throw new Error(
        `BasisKtx2Encoder.encode: rgba length ${rgba.byteLength} != ${width}*${height}*4`,
      );
    }

    const [codec, ktx] = await Promise.all([
      this.ensureCodec(),
      this.ensureKtx(),
    ]);

    let levelBytes: Uint8Array;
    let vkFormat: number;
    let supercompressionScheme: number;
    let uncompressedByteLength: number;

    if (this.transcoder) {
      // Hand off to the real basis encoder.
      const out = await this.transcoder.encode(rgba, width, height, opts);
      levelBytes = out.bytes;
      vkFormat = out.vkFormat;
      supercompressionScheme = ktx.KHR_SUPERCOMPRESSION_NONE;
      uncompressedByteLength = out.bytes.byteLength;
    } else {
      // Fallback: RGBA8/sRGB + ZLIB supercompression. Still a valid KTX2.
      const compressed = codec.deflate(rgba);
      levelBytes = compressed;
      vkFormat = ktx.VK_FORMAT_R8G8B8A8_SRGB;
      supercompressionScheme = ktx.KHR_SUPERCOMPRESSION_ZLIB;
      uncompressedByteLength = rgba.byteLength;
    }

    const container: KTX2Container = {
      vkFormat,
      typeSize: 1,
      pixelWidth: width,
      pixelHeight: height,
      pixelDepth: 0,
      layerCount: 0,
      faceCount: 1,
      levelCount: 1,
      supercompressionScheme,
      levels: [
        {
          levelData: levelBytes,
          uncompressedByteLength,
        },
      ],
      dataFormatDescriptor: [makeRgba8SrgbDfd(ktx)],
      keyValue: {
        KTXorientation: 'rd',
        KTXwriter: `@s2d/assets BasisKtx2Encoder (${opts.mode} q=${opts.quality})`,
      },
      globalData: null,
    };

    return ktx.write(container);
  }

  /**
   * Decode a KTX2 file produced by this encoder back to RGBA8 + dims.
   *
   * Supports the ZLIB-supercompressed RGBA8 path used by the fallback. When
   * a Basis transcoder is registered with a `decode` method, callers should
   * route through it directly; this method is intended for round-trip tests
   * and for renderer-side bring-up.
   */
  async decode(
    payload: Uint8Array,
  ): Promise<{ rgba: Uint8Array; width: number; height: number }> {
    const [codec, ktx] = await Promise.all([
      this.ensureCodec(),
      this.ensureKtx(),
    ]);
    const container = ktx.read(payload);

    const level0 = container.levels[0];
    if (!level0) throw new Error('BasisKtx2Encoder.decode: no mip level 0');

    let rgba: Uint8Array;
    if (container.supercompressionScheme === ktx.KHR_SUPERCOMPRESSION_ZLIB) {
      rgba = codec.inflate(level0.levelData);
    } else if (container.supercompressionScheme === ktx.KHR_SUPERCOMPRESSION_NONE) {
      // Caller may have stamped raw bytes (or basis-encoded bytes, which we
      // can't transcode here). Return as-is.
      rgba = level0.levelData;
    } else {
      throw new Error(
        `BasisKtx2Encoder.decode: unsupported supercompression scheme ${container.supercompressionScheme}`,
      );
    }

    return {
      rgba,
      width: container.pixelWidth,
      height: container.pixelHeight,
    };
  }
}
