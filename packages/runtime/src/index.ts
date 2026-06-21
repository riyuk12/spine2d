// @s2d/runtime — public barrel.
//
// This is the canonical entry point. Bundles both WebGPU and WebGL2
// backends via `@s2d/renderer`. For a smaller WebGL2-only build (legacy
// fallback), import from `@s2d/runtime/webgl2-only` instead.

export { Player } from './player.js';
export type {
  PlayerOptions,
  PlayerEvents,
  PlayerEventName,
  PlayerEventHandler,
} from './types.js';
export { EventEmitter } from './event-emitter.js';
export { FrameScheduler } from './scheduler.js';
export { PerfGuard } from './perf-guard.js';
export { loadSceneFromUrl, loadSceneAndAtlas } from './loader.js';

export const VERSION = '0.0.0';
