/**
 * Renderer — public entry point. Picks a backend at boot, delegates to it.
 *
 * Branch policy:
 *   - If `navigator.gpu` exists AND adapter request succeeds → WebGPU.
 *   - Else if `canvas.getContext('webgl2')` succeeds → WebGL2.
 *   - Else throws.
 *
 * Backend selection happens once inside `init()`. After that all calls
 * are direct (no per-call dispatch).
 */

import type {
  AtlasUploadOpts,
  IBackend,
  IRenderer,
  Scene,
} from './types.js';
import { WebGPUBackend } from './webgpu/backend.js';
import { WebGL2Backend } from './webgl2/backend.js';

export interface RendererOptions {
  /** Force a backend; default = auto-detect. Useful for tests. */
  forceBackend?: 'webgpu' | 'webgl2';
  /** Device-pixel-ratio. Default `globalThis.devicePixelRatio ?? 1`. */
  dpr?: number;
}

export class Renderer implements IRenderer {
  backend: 'webgpu' | 'webgl2' | null = null;

  private _backend: IBackend | null = null;
  private readonly _opts: RendererOptions;
  private _pendingResize: { w: number; h: number; dpr: number } | null = null;

  constructor(opts: RendererOptions = {}) {
    this._opts = opts;
  }

  async init(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<void> {
    // Pick backend.
    const want = this._opts.forceBackend ?? (await detectBackend());
    if (want === 'webgpu') {
      const b = new WebGPUBackend();
      try {
        await b.init(canvas);
        this._backend = b;
        this.backend = 'webgpu';
      } catch (err) {
        // Adapter / device acquisition can race; fall back to GL2.
        // eslint-disable-next-line no-console
        console.warn('[renderer] WebGPU init failed, falling back to WebGL2:', err);
        const g = new WebGL2Backend();
        await g.init(canvas);
        this._backend = g;
        this.backend = 'webgl2';
      }
    } else {
      const g = new WebGL2Backend();
      await g.init(canvas);
      this._backend = g;
      this.backend = 'webgl2';
    }

    const dpr = this._opts.dpr ?? (globalThis.devicePixelRatio ?? 1);
    const w = (canvas as HTMLCanvasElement).width || 1;
    const h = (canvas as HTMLCanvasElement).height || 1;
    this._backend.resize(Math.max(1, Math.floor(w / dpr)), Math.max(1, Math.floor(h / dpr)), dpr);

    // Apply any resize that arrived before init() completed.
    if (this._pendingResize) {
      const p = this._pendingResize;
      this._pendingResize = null;
      this._backend.resize(p.w, p.h, p.dpr);
    }
  }

  loadAtlas(bitmap: ImageBitmap, opts?: AtlasUploadOpts): number {
    return this._require().loadAtlas(bitmap, opts);
  }

  setBoneMatrices(matrices: Float32Array, boneCount: number): void {
    if (!this._backend) return;
    this._backend.setBoneMatrices(matrices, boneCount);
  }

  drawScene(scene: Scene, time: number): void {
    if (!this._backend) return;
    this._backend.drawScene(scene, time);
  }

  resize(width: number, height: number, dpr?: number): void {
    const d = dpr ?? this._opts.dpr ?? 1;
    if (!this._backend) {
      // Pre-init resize: remember the dims; init() will apply them.
      this._pendingResize = { w: width, h: height, dpr: d };
      return;
    }
    this._backend.resize(width, height, d);
  }

  destroy(): void {
    this._backend?.destroy();
    this._backend = null;
    this.backend = null;
  }

  /** Test/diagnostic: expose the active backend. */
  _unsafeBackend(): IBackend | null {
    return this._backend;
  }

  private _require(): IBackend {
    if (!this._backend) throw new Error('[renderer] init() not called');
    return this._backend;
  }
}

/* ------------------------------------------------------------------ */

async function detectBackend(): Promise<'webgpu' | 'webgl2'> {
  if (typeof navigator !== 'undefined' && navigator.gpu) {
    try {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) return 'webgpu';
    } catch {
      /* fall through */
    }
  }
  return 'webgl2';
}
