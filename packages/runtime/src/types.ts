// Public types for @s2d/runtime. Keep this file dependency-free — it is
// re-exported from `index.ts` and we don't want it dragging in workspace
// modules through type-only re-exports.

export interface PlayerOptions {
  /**
   * Canvas (DOM or Offscreen) the runtime will render into. Required even
   * for headless contexts that proxy an OffscreenCanvas from a worker.
   */
  canvas: HTMLCanvasElement | OffscreenCanvas;
  /**
   * `.s2d` binary blob. Strings are fetched (CORS rules apply); ArrayBuffers
   * are taken as-is, zero-copy.
   */
  src: string | ArrayBuffer;
  /**
   * Atlas image. `string` → fetched & decoded; `ArrayBuffer` → assumed
   * to be a KTX2 payload; `ImageBitmap` → uploaded directly.
   */
  atlas: string | ArrayBuffer | ImageBitmap;
  /**
   * Preferred GPU backend. `'auto'` (default) tries WebGPU then falls back
   * to WebGL2.
   */
  preferredBackend?: 'webgpu' | 'webgl2' | 'auto';
  /**
   * Start ticking on rAF immediately after `create()` resolves. Default: true.
   */
  autoStart?: boolean;
  /**
   * Pause the rAF loop when the canvas is intersection-clipped out of the
   * viewport. Default: true.
   */
  pauseOffscreen?: boolean;
  /**
   * Device-pixel-ratio override. Default: `globalThis.devicePixelRatio ?? 1`.
   */
  pixelRatio?: number;
}

export interface PlayerEvents {
  /** Fired once after create() finishes loading + initialising. */
  ready: void;
  /** A user-authored animation event was sampled. */
  event: { name: string; data?: unknown };
  /** A state-machine transition fired. */
  transition: { from: string; to: string };
  /** Internal error (rendering or sampling). Player keeps running. */
  error: Error;
}

export type PlayerEventName = keyof PlayerEvents;
export type PlayerEventHandler<K extends PlayerEventName> = (
  payload: PlayerEvents[K],
) => void;
