/**
 * In-memory cache of imported asset ImageBitmaps, keyed by AssetRef.id.
 * Lives outside the document since ImageBitmap is not JSON-serializable.
 *
 * The maps are parked on `globalThis` so that Vite HMR / dual-module
 * serving doesn't end up with two different `_bitmaps` instances (one
 * receiving the writes via the assetAdapter, another being read by the
 * sceneBuilder — same diagnosis as `singleton.ts`).
 */

import type { Id } from '@s2d/document';

const BITMAPS_KEY = '__s2d_asset_bitmaps__';
const URLS_KEY = '__s2d_asset_urls__';

const _g = globalThis as unknown as Record<string, unknown>;
if (!_g[BITMAPS_KEY]) _g[BITMAPS_KEY] = new Map<Id, ImageBitmap>();
if (!_g[URLS_KEY]) _g[URLS_KEY] = new Map<Id, string>();
const _bitmaps = _g[BITMAPS_KEY] as Map<Id, ImageBitmap>;
const _urls = _g[URLS_KEY] as Map<Id, string>;

export function setAssetBitmap(id: Id, bitmap: ImageBitmap, blobUrl: string): void {
  _bitmaps.set(id, bitmap);
  _urls.set(id, blobUrl);
}

export function getAssetBitmap(id: Id): ImageBitmap | undefined {
  return _bitmaps.get(id);
}

export function getAssetBitmapURL(id: Id): string | undefined {
  return _urls.get(id);
}

export function removeAsset(id: Id): void {
  const url = _urls.get(id);
  if (url) URL.revokeObjectURL(url);
  _bitmaps.delete(id);
  _urls.delete(id);
}

export function clearAssetBitmaps(): void {
  for (const url of _urls.values()) URL.revokeObjectURL(url);
  _bitmaps.clear();
  _urls.clear();
}
