/**
 * Global playhead time store.
 *
 * The skinned renderer reads the current playhead each frame to sample the
 * active animation for every collection. The Timeline package (Agent A5) is
 * expected to drive `setPlayhead()` from the user's scrubbing / playback
 * controls. Until then it sits at 0 and the renderer falls back to bind pose.
 *
 * Time is in **seconds** to match `KeyframeDoc.time`.
 *
 * Singleton — there is exactly one playhead at any moment.
 */

export type PlayheadListener = (time: number) => void;

const DEV = (import.meta as { env?: { DEV?: boolean } }).env?.DEV ?? false;
/** Throttle diagnostic logs to ~10/s so the console stays readable. */
const PLAYHEAD_LOG_THROTTLE_MS = 100;

let _time = 0;
let _lastLogMs = 0;
const _listeners = new Set<PlayheadListener>();

export function getPlayhead(): number {
  return _time;
}

export function setPlayhead(t: number): void {
  if (t === _time) return;
  _time = t;
  if (DEV) {
    const now =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - _lastLogMs >= PLAYHEAD_LOG_THROTTLE_MS) {
      _lastLogMs = now;
      // eslint-disable-next-line no-console
      console.info(`[playhead] t=${t.toFixed(3)}`);
    }
  }
  for (const l of _listeners) {
    try {
      l(t);
    } catch (err) {
      // Never let a listener bring down the renderer loop.
      // eslint-disable-next-line no-console
      console.error('[playheadStore] listener threw', err);
    }
  }
}

/** Subscribe to playhead changes. Returns an unsubscribe function. */
export function subscribe(listener: PlayheadListener): () => void {
  _listeners.add(listener);
  return () => {
    _listeners.delete(listener);
  };
}

/** Test/reset helper. */
export function _reset(): void {
  _time = 0;
  _lastLogMs = 0;
  _listeners.clear();
}
