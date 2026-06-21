/**
 * Module-level singleton wiring DocumentStore + SelectionStore + persistence.
 *
 * The editor is a single-user, single-window app, so a process-wide singleton
 * is fine. Tests can spin up their own AdapterContext via createAdapterContext.
 */

import {
  createAdapterContext,
  createPlaybackAdapter,
  type AdapterContext,
  type DocumentAdapter,
  type PlaybackAdapter,
} from './documentAdapter';

/**
 * Vite serves the same TS module to multiple bundle graphs via different
 * specifiers (e.g. `/src/adapters/singleton.ts` vs `/@fs/...`), and HMR can
 * re-instantiate the module. A module-level `let _ctx` then ends up
 * duplicated, giving the renderer one store and our dynamic-import test
 * harness another. We park the singleton on `globalThis` so every module
 * instance shares the same `AdapterContext`.
 */
const SINGLETON_KEY = '__s2d_adapter_ctx_singleton__';

export function getAdapterSingleton(): AdapterContext {
  const g = globalThis as unknown as Record<string, AdapterContext | undefined>;
  let ctx = g[SINGLETON_KEY];
  if (!ctx) {
    ctx = createAdapterContext();
    g[SINGLETON_KEY] = ctx;
  }
  return ctx;
}

export const documentAdapter: DocumentAdapter = new Proxy({} as DocumentAdapter, {
  get(_t, prop: keyof DocumentAdapter) {
    return (getAdapterSingleton().adapter as Record<string, unknown>)[prop as string];
  },
});

const _playback = createPlaybackAdapter();
export const playbackAdapter: PlaybackAdapter = _playback;
