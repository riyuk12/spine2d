/**
 * @s2d/assets — main-thread barrel.
 *
 * All heavy work (decoding / trimming / packing / compression) is delegated
 * to a Web Worker via Comlink. Use `AssetPipeline` from this entry point.
 *
 * The worker itself lives at `@s2d/assets/worker` and is loaded lazily by
 * the `AssetPipeline` class.
 */

export type {
  Atlas,
  AtlasRect,
  ImportedAsset,
  AssetPipelineAPI,
  Vec2Like,
  SizeLike,
  RectLike,
} from './types.js';

export { AssetPipeline } from './worker-client.js';

// Pure helpers safe to call on the main thread too — handy for tests
// and for callers that want to bypass the worker.
export { trimAlpha } from './trim.js';
export { packMaxRects } from './packer/maxrects.js';
export { buildAtlas } from './packer/atlas-builder.js';
export { generateMipmaps } from './mipmaps.js';
export {
  encodeKtx2,
  decodeKtx2,
  setKtx2Encoder,
  getKtx2Encoder,
  registerBrowserKtx2Encoder,
} from './compress/ktx2.js';
export type { Ktx2Encoder } from './compress/ktx2.js';
export { BasisKtx2Encoder } from './compress/basis-encoder.js';
export type {
  BasisEncodeOptions,
  BasisMode,
  BasisTranscoder,
} from './compress/basis-encoder.js';
export { importPNG } from './import/png.js';
export { importSVG } from './import/svg.js';
export { importPSD } from './import/psd.js';
