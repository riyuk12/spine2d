/**
 * Animation event firing.
 *
 * Each `PlaybackController.tick()` advances the playhead and notifies the
 * editor through `onTick(prev, current)`. We walk every event track in
 * every active animation of every *visible* collection and fire any
 * keyframe whose `time` falls in the half-open interval `(prev, current]`.
 *
 * On loop wrap, the controller calls us twice — once for `(prev, duration]`,
 * once for `(0, current]` — so events near the loop boundary still fire
 * exactly once per cycle.
 *
 * Scrubbing does NOT fire events. The Timeline writes to the playhead store
 * directly (via `setPlayhead`); only forward `tick()` runs through here.
 *
 * Times are in **seconds**, matching `KeyframeDoc.time`.
 *
 * Singleton state is parked on `globalThis` to survive Vite's dual-module
 * hot-reload duplication (same pattern as `adapters/singleton.ts`).
 */

import type { Document } from '@s2d/document';

/** Fired for every event-track keyframe crossed during forward playback. */
export type AnimationEventListener = (
  name: string,
  time: number,
  payload: unknown,
) => void;

interface DispatcherState {
  listeners: Set<AnimationEventListener>;
}

const SINGLETON_KEY = '__s2d_event_dispatcher_singleton__';

function getState(): DispatcherState {
  const g = globalThis as unknown as Record<string, DispatcherState | undefined>;
  let s = g[SINGLETON_KEY];
  if (s === undefined) {
    s = { listeners: new Set() };
    g[SINGLETON_KEY] = s;
  }
  return s;
}

/** Subscribe to animation events. Returns an unsubscribe function. */
export function subscribeAnimationEvents(
  listener: AnimationEventListener,
): () => void {
  const s = getState();
  s.listeners.add(listener);
  return () => {
    s.listeners.delete(listener);
  };
}

/**
 * Fire events for every event-track keyframe in `(prevTime, currentTime]`.
 * No-op on backward or stationary time — wrap is the caller's job to split.
 */
export function dispatchAnimationEvents(
  doc: Document,
  prevTime: number,
  currentTime: number,
): void {
  if (currentTime <= prevTime) return;
  const s = getState();
  if (s.listeners.size === 0) return;

  for (const cid of doc.collectionOrder) {
    const collection = doc.collections[cid];
    if (collection === undefined || !collection.visible) continue;
    const animId = collection.activeAnimationId;
    if (animId === null) continue;
    const anim = doc.animations[animId];
    if (anim === undefined) continue;

    const keyframes = anim.keyframes;
    const tracks = anim.tracks;
    for (const trackId in tracks) {
      const track = tracks[trackId];
      if (track === undefined || track.target.kind !== 'event') continue;
      const name = track.target.name;
      const ids = track.keyframeIds;
      for (let i = 0; i < ids.length; i++) {
        const kid = ids[i];
        if (kid === undefined) continue;
        const kf = keyframes[kid];
        if (kf === undefined) continue;
        // keyframeIds is sorted by time; we can stop early once past
        // the right edge of the interval.
        if (kf.time > currentTime) break;
        if (kf.time > prevTime) {
          dispatch(s, name, kf.time, kf.value);
        }
      }
    }
  }
}

function dispatch(
  s: DispatcherState,
  name: string,
  time: number,
  payload: unknown,
): void {
  for (const l of s.listeners) {
    try {
      l(name, time, payload);
    } catch (err) {
      // Never let a listener take down the playback loop.
      // eslint-disable-next-line no-console
      console.error('[eventDispatcher] listener threw', err);
    }
  }
}

/** Test-only reset. */
export function _resetEventDispatcher(): void {
  getState().listeners.clear();
}
