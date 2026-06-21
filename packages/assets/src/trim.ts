/**
 * Tight bounding-box trim of transparent borders.
 *
 * Pure function over pixel data — works in both worker and main thread,
 * and (importantly for tests) against a synthetic ImageData built from a
 * Uint8ClampedArray, so no `OffscreenCanvas` is required at test time.
 */

import type { RectLike } from './types.js';

export interface TrimResult {
  trimmed: ImageBitmap;
  rect: RectLike;
}

/** Internal: scan an RGBA buffer for the alpha bounding box. */
export function findAlphaBounds(
  data: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  threshold = 0,
): RectLike {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  // Walk row-major; the alpha channel is the 4th byte of every pixel.
  for (let y = 0; y < height; y++) {
    const rowStart = y * width * 4;
    for (let x = 0; x < width; x++) {
      const a = data[rowStart + x * 4 + 3] ?? 0;
      if (a > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < 0 || maxY < 0) {
    // Fully transparent — return a 1×1 rect at origin to keep callers safe.
    return { x: 0, y: 0, w: 0, h: 0 };
  }

  return {
    x: minX,
    y: minY,
    w: maxX - minX + 1,
    h: maxY - minY + 1,
  };
}

/**
 * Trim transparent borders from `bitmap`.
 *
 * Pixels with `alpha > threshold` are considered opaque. Default threshold of
 * 0 means "any non-fully-transparent pixel counts".
 *
 * Returns the cropped `ImageBitmap` plus the rect (in the source bitmap's
 * coordinate space) it occupied. If the entire bitmap is transparent, the
 * returned `trimmed` is a 1×1 transparent bitmap and `rect.w === rect.h === 0`.
 */
export async function trimAlpha(
  bitmap: ImageBitmap,
  threshold = 0,
): Promise<TrimResult> {
  const { width, height } = bitmap;

  // Render onto an OffscreenCanvas to read pixel data back.
  const off = new OffscreenCanvas(width, height);
  const ctx = off.getContext('2d');
  if (!ctx) throw new Error('Failed to create 2D context for trimAlpha');
  ctx.drawImage(bitmap, 0, 0);
  const imgData = ctx.getImageData(0, 0, width, height);

  const rect = findAlphaBounds(imgData.data, width, height, threshold);

  if (rect.w === 0 || rect.h === 0) {
    const empty = new OffscreenCanvas(1, 1);
    const trimmed = await createImageBitmap(empty);
    return { trimmed, rect };
  }

  const trimmed = await createImageBitmap(
    bitmap,
    rect.x,
    rect.y,
    rect.w,
    rect.h,
  );
  return { trimmed, rect };
}
