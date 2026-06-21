/**
 * Main-thread façade over the @s2d/assets worker.
 *
 * The worker is lazy-instantiated on first use — opening a project that
 * never imports assets pays zero cost.
 */

// @ts-ignore — comlink is a runtime peer
import * as Comlink from 'comlink';

import type {
  AssetPipelineAPI,
  Atlas,
  ImportedAsset,
} from './types.js';

export interface AssetPipelineOptions {
  /**
   * Override worker construction. Defaults to:
   *   new Worker(new URL('./worker/asset-worker.js', import.meta.url),
   *              { type: 'module' })
   *
   * Tests / non-browser hosts can supply a stub Endpoint here.
   */
  createWorker?: () => Worker;
  /**
   * Pre-built Comlink Endpoint. Takes precedence over `createWorker`. Useful
   * for unit tests where you wire a `MessageChannel` directly to a mock.
   */
  endpoint?: Comlink.Endpoint;
}

export class AssetPipeline implements AssetPipelineAPI {
  private opts: AssetPipelineOptions;
  private worker: Worker | null = null;
  private remote: Comlink.Remote<AssetPipelineAPI> | null = null;

  constructor(opts: AssetPipelineOptions = {}) {
    this.opts = opts;
  }

  private ensure(): Comlink.Remote<AssetPipelineAPI> {
    if (this.remote) return this.remote;

    if (this.opts.endpoint) {
      this.remote = Comlink.wrap<AssetPipelineAPI>(this.opts.endpoint);
      return this.remote;
    }

    const create =
      this.opts.createWorker ??
      (() =>
        // Use a .ts URL for Vite dev/build (handled natively as a TS Worker).
        // In production tsup builds, swap to .js — for now we ship through Vite only.
        new Worker(new URL('./worker/asset-worker.ts', import.meta.url), {
          type: 'module',
        }));
    this.worker = create();
    this.remote = Comlink.wrap<AssetPipelineAPI>(
      this.worker as unknown as Comlink.Endpoint,
    );
    return this.remote;
  }

  importFiles(files: File[]): Promise<ImportedAsset[]> {
    return this.ensure().importFiles(files);
  }

  buildAtlas(assets: ImportedAsset[], maxSize?: number): Promise<Atlas> {
    return this.ensure().buildAtlas(assets, maxSize);
  }

  compressKtx2(atlas: Atlas): Promise<Uint8Array> {
    return this.ensure().compressKtx2(atlas);
  }

  /** Tear down the worker. Subsequent calls will spin a fresh one. */
  dispose(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.remote = null;
  }
}
