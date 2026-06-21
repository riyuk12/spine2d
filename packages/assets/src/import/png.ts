/**
 * PNG / JPEG / WebP importer.
 *
 * Browser's `createImageBitmap` handles all of these natively. We then trim
 * transparent borders (no-op for JPEG, useful for PNG) and emit a single
 * `ImportedAsset`.
 */

import { trimAlpha } from '../trim.js';
import type { ImportedAsset } from '../types.js';

let pngIdCounter = 0;
function nextId(prefix: string): string {
  pngIdCounter += 1;
  // Best-effort uuid-ish; collisions don't matter inside a single project.
  return `${prefix}-${Date.now().toString(36)}-${pngIdCounter.toString(36)}`;
}

export async function importPNG(file: File): Promise<ImportedAsset> {
  const sourceBitmap = await createImageBitmap(file);
  const originalSize = { w: sourceBitmap.width, h: sourceBitmap.height };

  const { trimmed, rect } = await trimAlpha(sourceBitmap);

  // Pivot defaults to the visual center of the original (pre-trim) image,
  // expressed in original-image space. Downstream tooling can override.
  const pivot = {
    x: originalSize.w / 2,
    y: originalSize.h / 2,
  };

  // Release the source bitmap — we kept what we needed.
  sourceBitmap.close();

  const name = file.name.replace(/\.[^.]+$/, '') || 'image';

  return {
    id: nextId('png'),
    name,
    bitmap: trimmed,
    pivot,
    originalSize,
    trimmedRect: rect.w === 0
      ? { x: 0, y: 0, w: 0, h: 0 }
      : rect,
  };
}
