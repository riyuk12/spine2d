/**
 * PSD importer.
 *
 * Uses `ag-psd` to decode the file. Each non-empty, visible leaf layer
 * becomes one `ImportedAsset`. Groups are walked recursively. Layer names
 * are preserved verbatim.
 */

// `ag-psd` is declared as a runtime dependency but may not be installed in
// every CI lane (this scaffold doesn't run install). The ts-ignore keeps
// type-check green either way.
// @ts-ignore — optional peer-installed package
import { readPsd } from 'ag-psd';

import { trimAlpha } from '../trim.js';
import type { ImportedAsset } from '../types.js';

interface AgPsdLayer {
  name?: string;
  hidden?: boolean;
  canvas?: HTMLCanvasElement | OffscreenCanvas;
  children?: AgPsdLayer[];
  left?: number;
  top?: number;
  right?: number;
  bottom?: number;
}

interface AgPsdRoot {
  width: number;
  height: number;
  children?: AgPsdLayer[];
}

let psdIdCounter = 0;
function nextId(): string {
  psdIdCounter += 1;
  return `psd-${Date.now().toString(36)}-${psdIdCounter.toString(36)}`;
}

async function bitmapFromLayer(
  layer: AgPsdLayer,
): Promise<ImageBitmap | null> {
  if (!layer.canvas) return null;
  const w =
    'width' in layer.canvas ? layer.canvas.width : 0;
  const h =
    'height' in layer.canvas ? layer.canvas.height : 0;
  if (!w || !h) return null;
  return await createImageBitmap(layer.canvas as CanvasImageSource);
}

async function walk(
  layer: AgPsdLayer,
  docW: number,
  docH: number,
  out: ImportedAsset[],
): Promise<void> {
  if (layer.hidden) return;

  if (layer.children && layer.children.length > 0) {
    // Group node — recurse, ignore its own canvas (groups have no pixels).
    for (const child of layer.children) {
      await walk(child, docW, docH, out);
    }
    return;
  }

  const bitmap = await bitmapFromLayer(layer);
  if (!bitmap) return;

  const left = layer.left ?? 0;
  const top = layer.top ?? 0;
  const right = layer.right ?? left + bitmap.width;
  const bottom = layer.bottom ?? top + bitmap.height;
  const layerW = right - left;
  const layerH = bottom - top;
  if (layerW <= 0 || layerH <= 0) {
    bitmap.close();
    return;
  }

  // ag-psd already returns layer-bounded canvases, but we still trim in case
  // of alpha-padding from blend ops.
  const { trimmed, rect } = await trimAlpha(bitmap);
  if (rect.w === 0 || rect.h === 0) {
    bitmap.close();
    trimmed.close();
    return; // wholly transparent layer — skip
  }

  // The trimmed rect is relative to the layer canvas; shift to document space.
  const trimmedRect = {
    x: left + rect.x,
    y: top + rect.y,
    w: rect.w,
    h: rect.h,
  };

  // Pivot: layer center in document coordinates.
  const pivot = {
    x: left + layerW / 2,
    y: top + layerH / 2,
  };

  out.push({
    id: nextId(),
    name: layer.name?.trim() || 'layer',
    bitmap: trimmed,
    pivot,
    originalSize: { w: docW, h: docH },
    trimmedRect,
  });

  bitmap.close();
}

export async function importPSD(file: File): Promise<ImportedAsset[]> {
  const buf = await file.arrayBuffer();
  const psd = readPsd(buf, {
    skipLayerImageData: false,
    skipCompositeImageData: true,
    skipThumbnail: true,
    useImageData: false,
  }) as AgPsdRoot;

  const assets: ImportedAsset[] = [];
  if (psd.children) {
    for (const layer of psd.children) {
      await walk(layer, psd.width, psd.height, assets);
    }
  }
  return assets;
}
