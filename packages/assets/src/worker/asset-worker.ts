/**
 * @s2d/assets worker entry.
 *
 * Exposes the asset pipeline over Comlink so the main thread can call it as
 * if it were a local async API. All decoding / trimming / packing happens
 * here so the UI thread never blocks.
 *
 * Loaded via:
 *   new Worker(new URL('@s2d/assets/worker', import.meta.url), { type: 'module' })
 */

/// <reference lib="WebWorker" />

// @ts-ignore — comlink is a runtime peer
import * as Comlink from 'comlink';

import { importPNG } from '../import/png.js';
import { importSVG } from '../import/svg.js';
import { importPSD } from '../import/psd.js';
import { buildAtlas as buildAtlasImpl } from '../packer/atlas-builder.js';
import { encodeKtx2 } from '../compress/ktx2.js';
import type {
  Atlas,
  AssetPipelineAPI,
  ImportedAsset,
} from '../types.js';

declare const self: DedicatedWorkerGlobalScope;

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

async function importOne(file: File): Promise<ImportedAsset[]> {
  const ext = extOf(file.name);
  switch (ext) {
    case 'psd':
      return await importPSD(file);
    case 'svg':
      return [await importSVG(file, 96)];
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'webp':
    case 'gif':
    case 'bmp':
      return [await importPNG(file)];
    default:
      // Fallback: try as a raster image; if it fails, surface the error.
      return [await importPNG(file)];
  }
}

const api: AssetPipelineAPI = {
  async importFiles(files: File[]): Promise<ImportedAsset[]> {
    const out: ImportedAsset[] = [];
    for (const f of files) {
      const assets = await importOne(f);
      out.push(...assets);
    }
    return out;
  },

  async buildAtlas(
    assets: ImportedAsset[],
    maxSize = 2048,
  ): Promise<Atlas> {
    // Auto-grow strategy: start at requested size, double on failure up to 8192.
    let size = maxSize;
    while (size <= 8192) {
      const atlas = await buildAtlasImpl(assets, size);
      if (atlas) return atlas;
      size *= 2;
    }
    throw new Error(
      `buildAtlas: assets do not fit even in 8192×8192 (started at ${maxSize})`,
    );
  },

  async compressKtx2(atlas: Atlas): Promise<Uint8Array> {
    return await encodeKtx2(atlas);
  },
};

Comlink.expose(api, self as unknown as Comlink.Endpoint);

// Type re-export so callers can do `import type { WorkerAPI } from '...worker'`.
export type WorkerAPI = typeof api;
