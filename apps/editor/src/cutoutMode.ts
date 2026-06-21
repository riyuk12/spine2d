/**
 * cutoutMode — module-level singleton for the in-viewport "Cutout Mode".
 *
 * When `active` is true, the viewport stops rendering the normal scene and
 * instead shows a single asset (identified by `assetId`) at world origin so
 * the user can draw polygon cutouts on it with the KnifeTool. The toggle
 * lives in the TopBar and is owned outside the document so that toggling
 * cutout mode does not pollute undo/redo.
 *
 * Singleton state is parked on `globalThis` to survive Vite's dual-module
 * hot-reload duplication — same pattern as `adapters/singleton.ts` and
 * `playback/eventDispatcher.ts`.
 */

import { useSyncExternalStore } from 'react';

export interface CutoutModeState {
  active: boolean;
  assetId: string | null;
}

type Listener = () => void;

interface CutoutModeStore {
  state: CutoutModeState;
  listeners: Set<Listener>;
}

const SINGLETON_KEY = '__s2d_cutout_mode_singleton__';

function getStore(): CutoutModeStore {
  const g = globalThis as unknown as Record<string, CutoutModeStore | undefined>;
  let s = g[SINGLETON_KEY];
  if (s === undefined) {
    s = {
      state: { active: false, assetId: null },
      listeners: new Set(),
    };
    g[SINGLETON_KEY] = s;
  }
  return s;
}

export function getCutoutMode(): CutoutModeState {
  return getStore().state;
}

/**
 * Shallow-merge `next` into the current state and notify subscribers.
 * Listeners are invoked synchronously after the state mutation; each one
 * is wrapped in try/catch so a single bad listener can't bring down the
 * rest of the subscriber list.
 */
export function setCutoutMode(next: Partial<CutoutModeState>): void {
  const s = getStore();
  s.state = { ...s.state, ...next };
  for (const l of s.listeners) {
    try {
      l();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[cutoutMode] subscriber threw:', err);
    }
  }
}

export function subscribeCutoutMode(listener: Listener): () => void {
  const s = getStore();
  s.listeners.add(listener);
  return () => {
    s.listeners.delete(listener);
  };
}

/** React hook — re-renders the component when cutout mode changes. */
export function useCutoutMode(): CutoutModeState {
  return useSyncExternalStore(
    (cb) => subscribeCutoutMode(cb),
    () => getStore().state,
    () => getStore().state,
  );
}
