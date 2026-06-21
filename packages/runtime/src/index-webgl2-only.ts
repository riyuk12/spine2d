// @s2d/runtime/webgl2-only — fallback bundle for environments without WebGPU.
//
// Same Player API as the main entry, but pre-pins `preferredBackend` to
// `'webgl2'` so the WebGPU backend code in `@s2d/renderer` is unreachable
// and tree-shakes out of the final bundle. Target gz size: <12KB.

import { Player as CorePlayer } from './player.js';
import type { PlayerOptions } from './types.js';

export type { PlayerOptions, PlayerEvents, PlayerEventName, PlayerEventHandler } from './types.js';
export { EventEmitter } from './event-emitter.js';
export { FrameScheduler } from './scheduler.js';
export { PerfGuard } from './perf-guard.js';
export { loadSceneFromUrl, loadSceneAndAtlas } from './loader.js';

export const VERSION = '0.0.0-webgl2';

/** Thin re-export with a WebGL2-pinned `create` factory. */
export const Player = {
  create(opts: PlayerOptions) {
    return CorePlayer.create({ ...opts, preferredBackend: 'webgl2' });
  },
};
export type Player = CorePlayer;
