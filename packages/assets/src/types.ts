/**
 * Shared types for the @s2d/assets pipeline.
 *
 * `ImageBitmap` is used everywhere it is available because it is transferable
 * between the worker and the main thread without copying.
 */

export interface Vec2Like {
  x: number;
  y: number;
}

export interface SizeLike {
  w: number;
  h: number;
}

export interface RectLike {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * A single, fully decoded source asset (image / layer) ready to be packed.
 *
 * - `bitmap` is the trimmed image, only the non-transparent pixel envelope.
 * - `pivot` is in original-image coordinates (before trimming) — keeps the
 *   visual anchor stable after trim.
 * - `originalSize` is the pre-trim size.
 * - `trimmedRect` describes where the trimmed bitmap sits inside the original.
 */
export interface ImportedAsset {
  id: string;
  name: string;
  bitmap: ImageBitmap;
  pivot: Vec2Like;
  originalSize: SizeLike;
  trimmedRect: RectLike;
}

/**
 * One sub-image inside a packed atlas.
 *
 * - `rotated` is reserved for future 90° rotation packing — currently always `false`.
 */
export interface AtlasRect {
  assetId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotated: boolean;
}

/**
 * The packed atlas itself.
 *
 * - `rgba8` payload is an `ImageBitmap` (transferable, zero-copy).
 * - `ktx2` payload is a `Uint8Array` containing a serialized KTX2 container.
 */
export interface Atlas {
  width: number;
  height: number;
  format: 'rgba8' | 'ktx2';
  data: ImageBitmap | Uint8Array;
  rects: AtlasRect[];
}

/** Public API of the worker, mirrored by AssetPipeline on the main thread. */
export interface AssetPipelineAPI {
  importFiles(files: File[]): Promise<ImportedAsset[]>;
  buildAtlas(assets: ImportedAsset[], maxSize?: number): Promise<Atlas>;
  compressKtx2(atlas: Atlas): Promise<Uint8Array>;
}
