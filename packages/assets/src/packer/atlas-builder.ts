/**
 * Atlas builder — compositing pass.
 *
 * Drives MaxRects to compute placement, then blits each asset's bitmap into
 * an `OffscreenCanvas` and converts the result to an `ImageBitmap`. The
 * bitmap is transferable, so handing the resulting `Atlas` back across a
 * worker boundary is zero-copy.
 */

import { packBin, type PackInput } from './maxrects.js';
import type { Atlas, AtlasRect, ImportedAsset } from '../types.js';

/**
 * Build a packed RGBA8 atlas from `assets`.
 *
 * Layout strategy:
 * 1. Sort assets by descending area.
 * 2. Try to pack into `maxSize × maxSize`.
 * 3. If it fails, return `null` — caller can retry with a larger `maxSize`
 *    (typical doubling strategy: 1024 → 2048 → 4096 → 8192).
 *
 * On success, returns an `Atlas` with `format: 'rgba8'` and `data` as an
 * `ImageBitmap` ready to upload to a GPU texture (or to be transferred
 * back to the main thread).
 */
export async function buildAtlas(
  assets: ImportedAsset[],
  maxSize = 2048,
): Promise<Atlas | null> {
  if (assets.length === 0) {
    const empty = new OffscreenCanvas(1, 1);
    const bitmap = await empty.transferToImageBitmap();
    return {
      width: 1,
      height: 1,
      format: 'rgba8',
      data: bitmap,
      rects: [],
    };
  }

  const sorted = [...assets].sort(
    (a, b) =>
      b.bitmap.width * b.bitmap.height - a.bitmap.width * a.bitmap.height,
  );

  const inputs: PackInput[] = sorted.map((a) => ({
    id: a.id,
    w: a.bitmap.width,
    h: a.bitmap.height,
  }));

  const layout = packBin(inputs, maxSize, maxSize);
  if (layout.unplaced.length > 0) return null;

  // Compute the tight used size so we don't waste texture memory.
  let usedW = 0;
  let usedH = 0;
  for (const r of layout.rects) {
    if (r.x + r.w > usedW) usedW = r.x + r.w;
    if (r.y + r.h > usedH) usedH = r.y + r.h;
  }
  // Round up to next power of two for GPU friendliness.
  const pow2 = (n: number): number => {
    let p = 1;
    while (p < n) p <<= 1;
    return p;
  };
  const canvasW = Math.min(maxSize, pow2(Math.max(1, usedW)));
  const canvasH = Math.min(maxSize, pow2(Math.max(1, usedH)));

  const canvas = new OffscreenCanvas(canvasW, canvasH);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('buildAtlas: failed to acquire 2D context');

  // Clear to fully transparent.
  ctx.clearRect(0, 0, canvasW, canvasH);

  // Render each asset at its packed location.
  const byId = new Map(sorted.map((a) => [a.id, a]));
  const rects: AtlasRect[] = [];
  for (const r of layout.rects) {
    const asset = byId.get(r.id);
    if (!asset) continue;
    ctx.drawImage(asset.bitmap, r.x, r.y);
    rects.push({
      assetId: r.id,
      x: r.x,
      y: r.y,
      w: r.w,
      h: r.h,
      rotated: false,
    });
  }

  const bitmap = canvas.transferToImageBitmap();
  return {
    width: canvasW,
    height: canvasH,
    format: 'rgba8',
    data: bitmap,
    rects,
  };
}
