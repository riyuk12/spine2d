/**
 * SVG importer.
 *
 * SVG is rasterized to a bitmap at the requested DPI. We parse the SVG just
 * enough to read the intrinsic width / height (or viewBox), then draw it onto
 * an OffscreenCanvas at the scaled resolution.
 */

import { trimAlpha } from '../trim.js';
import type { ImportedAsset } from '../types.js';

const SVG_DEFAULT_DPI = 96;

let svgIdCounter = 0;
function nextId(): string {
  svgIdCounter += 1;
  return `svg-${Date.now().toString(36)}-${svgIdCounter.toString(36)}`;
}

interface SvgIntrinsicSize {
  width: number;
  height: number;
}

function readSvgIntrinsicSize(svgText: string): SvgIntrinsicSize {
  // Cheap, dependency-free parse: regex on the root <svg ...> attributes.
  const tag = svgText.match(/<svg\b[^>]*>/i);
  if (!tag) throw new Error('importSVG: no <svg> root element');
  const root = tag[0];

  const widthAttr = root.match(/\bwidth\s*=\s*"([^"]+)"/i)?.[1];
  const heightAttr = root.match(/\bheight\s*=\s*"([^"]+)"/i)?.[1];
  const viewBox = root.match(/\bviewBox\s*=\s*"([^"]+)"/i)?.[1];

  // Parse a CSS-ish length, treating %/em/etc. as bare numbers (fallback).
  const num = (raw: string | undefined): number | undefined => {
    if (!raw) return undefined;
    const m = raw.match(/-?\d*\.?\d+/);
    return m ? Number(m[0]) : undefined;
  };

  let w = num(widthAttr);
  let h = num(heightAttr);

  if ((w === undefined || h === undefined) && viewBox) {
    const parts = viewBox.split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
      w ??= parts[2];
      h ??= parts[3];
    }
  }

  if (!w || !h || w <= 0 || h <= 0) {
    throw new Error('importSVG: could not determine intrinsic size');
  }
  return { width: w, height: h };
}

/**
 * Rasterize an SVG to an `ImportedAsset` at `dpi` (CSS-pixels-per-inch
 * equivalent — 96 = 1× scale, 192 = 2×, etc).
 */
export async function importSVG(file: File, dpi: number): Promise<ImportedAsset> {
  const svgText = await file.text();
  const { width: intrinsicW, height: intrinsicH } = readSvgIntrinsicSize(svgText);

  const scale = Math.max(0.01, dpi / SVG_DEFAULT_DPI);
  const targetW = Math.max(1, Math.round(intrinsicW * scale));
  const targetH = Math.max(1, Math.round(intrinsicH * scale));

  // Wrap in a Blob with the SVG MIME so createImageBitmap can decode it.
  const blob = new Blob([svgText], { type: 'image/svg+xml' });
  const sourceBitmap = await createImageBitmap(blob, {
    resizeWidth: targetW,
    resizeHeight: targetH,
    resizeQuality: 'high',
  });

  const originalSize = { w: sourceBitmap.width, h: sourceBitmap.height };
  const { trimmed, rect } = await trimAlpha(sourceBitmap);

  const pivot = {
    x: originalSize.w / 2,
    y: originalSize.h / 2,
  };

  sourceBitmap.close();

  const name = file.name.replace(/\.[^.]+$/, '') || 'svg';

  return {
    id: nextId(),
    name,
    bitmap: trimmed,
    pivot,
    originalSize,
    trimmedRect: rect.w === 0 ? { x: 0, y: 0, w: 0, h: 0 } : rect,
  };
}
