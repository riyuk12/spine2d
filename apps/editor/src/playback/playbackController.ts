/**
 * Editor-global playback controller.
 *
 * Bridges the gap between the various play/pause/stop UIs (top-bar Play menu,
 * Space hotkey, Timeline transport) and the singleton `playheadStore`. When
 * `play()` is invoked we start a rAF loop that advances the playhead by the
 * frame's `dt` (seconds), looping at the longest active-animation duration
 * across visible collections. `pause()` halts the loop; `stop()` halts and
 * rewinds to 0.
 *
 * The controller deliberately does not own the playhead — it writes to the
 * singleton so every consumer (the SkinnedRenderer, the Timeline, debug
 * helpers) sees a single source of truth.
 *
 * Tests can inject a fake `now`/`raf`/`caf` triple to make the loop
 * deterministic without touching real timers.
 */

import { getPlayhead, setPlayhead } from './playheadStore';
import type { Document } from '@s2d/document';

const DEV = (import.meta as { env?: { DEV?: boolean } }).env?.DEV ?? false;

export interface PlaybackControllerOptions {
  /** Returns the live document (used to compute the loop duration). */
  getDocument: () => Document;
  /** Override for tests: monotonic milliseconds. */
  now?: () => number;
  /** Override for tests: rAF replacement returning a handle. */
  raf?: (cb: (t: number) => void) => number;
  caf?: (handle: number) => void;
  /** Default fallback duration in seconds when no animation has one. */
  fallbackDuration?: number;
  /**
   * Called after each forward tick with the `(prevTime, currentTime]` range
   * the playhead just covered. On loop wrap the callback fires twice in the
   * same tick — once for `(prev, duration]`, once for `(0, wrapped]`. The
   * event dispatcher uses this to fire animation events; backward seeks do
   * NOT invoke it.
   */
  onTick?: (prevTime: number, currentTime: number) => void;
}

const defaultRaf: (cb: (t: number) => void) => number =
  typeof requestAnimationFrame !== 'undefined'
    ? (cb) => requestAnimationFrame(cb)
    : (cb) => setTimeout(() => cb(Date.now()), 16) as unknown as number;

const defaultCaf: (h: number) => void =
  typeof cancelAnimationFrame !== 'undefined'
    ? (h) => cancelAnimationFrame(h)
    : (h) => clearTimeout(h as unknown as ReturnType<typeof setTimeout>);

const defaultNow: () => number =
  typeof performance !== 'undefined' ? () => performance.now() : () => Date.now();

export class PlaybackController {
  private playing = false;
  private rafHandle: number | null = null;
  private lastMs = 0;

  private readonly getDocument: () => Document;
  private readonly now: () => number;
  private readonly raf: (cb: (t: number) => void) => number;
  private readonly caf: (h: number) => void;
  private readonly fallbackDuration: number;
  private readonly onTick: ((prev: number, current: number) => void) | null;

  constructor(opts: PlaybackControllerOptions) {
    this.getDocument = opts.getDocument;
    this.now = opts.now ?? defaultNow;
    this.raf = opts.raf ?? defaultRaf;
    this.caf = opts.caf ?? defaultCaf;
    this.fallbackDuration = opts.fallbackDuration ?? 1;
    this.onTick = opts.onTick ?? null;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  /**
   * Start playing. If already playing, this is a no-op.
   *
   * Reads keyframe times from the live document each tick — duration is
   * computed as `max(animation.duration, max keyframe.time across active
   * animations of visible collections)` so newly-inserted keyframes outside
   * a stale duration still loop correctly.
   */
  play(): void {
    if (this.playing) return;
    this.playing = true;
    this.lastMs = this.now();
    if (DEV) console.info('[playback] play');
    this.schedule();
  }

  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.cancelFrame();
    if (DEV) console.info('[playback] pause');
  }

  stop(): void {
    this.playing = false;
    this.cancelFrame();
    setPlayhead(0);
    if (DEV) console.info('[playback] stop');
  }

  togglePlay(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  /** Manual tick for tests. Advances by `dtSec` and wraps at loop duration. */
  tick(dtSec: number): number {
    const duration = this.loopDuration();
    const prev = getPlayhead();
    const raw = prev + dtSec;
    let next: number;
    let wrapped = false;
    if (duration > 0 && raw >= duration) {
      next = raw % duration;
      wrapped = true;
    } else if (raw < 0) {
      next = duration > 0 ? ((raw % duration) + duration) % duration : 0;
    } else {
      next = raw;
    }
    setPlayhead(next);
    if (this.onTick !== null && dtSec > 0) {
      if (wrapped) {
        // Split the firing interval at the loop boundary so events near
        // either end of the cycle still fire exactly once per loop.
        try {
          this.onTick(prev, duration);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error('[playback] onTick threw', err);
        }
        try {
          this.onTick(0, next);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error('[playback] onTick threw', err);
        }
      } else {
        try {
          this.onTick(prev, next);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error('[playback] onTick threw', err);
        }
      }
    }
    return next;
  }

  /** Compute the effective loop length in seconds for the current document. */
  loopDuration(): number {
    const doc = this.getDocument();
    let best = 0;
    for (const cid of doc.collectionOrder) {
      const collection = doc.collections[cid];
      if (!collection || !collection.visible) continue;
      const animId = collection.activeAnimationId;
      if (animId === null) continue;
      const anim = doc.animations[animId];
      if (!anim) continue;
      if (anim.duration > best && anim.duration < 1e6) best = anim.duration;
      for (const k of Object.values(anim.keyframes)) {
        if (k.time > best) best = k.time;
      }
    }
    return best > 0 ? best : this.fallbackDuration;
  }

  dispose(): void {
    this.cancelFrame();
    this.playing = false;
  }

  private schedule(): void {
    if (!this.playing) return;
    this.rafHandle = this.raf((tMs) => {
      this.rafHandle = null;
      const prev = this.lastMs;
      this.lastMs = tMs;
      const dt = (tMs - prev) / 1000;
      if (dt > 0 && Number.isFinite(dt)) this.tick(dt);
      if (this.playing) this.schedule();
    });
  }

  private cancelFrame(): void {
    if (this.rafHandle != null) {
      this.caf(this.rafHandle);
      this.rafHandle = null;
    }
  }
}

// ---------------------------------------------------------------------------
// Singleton wiring
// ---------------------------------------------------------------------------

let _instance: PlaybackController | null = null;

/**
 * Install the editor-wide controller once. Call from a module that has
 * access to the document store (e.g. `singleton.ts` or `main.tsx`).
 */
export function installPlaybackController(opts: PlaybackControllerOptions): PlaybackController {
  if (_instance) _instance.dispose();
  _instance = new PlaybackController(opts);
  return _instance;
}

/** Returns the installed controller, or `null` when none has been installed yet. */
export function getPlaybackController(): PlaybackController | null {
  return _instance;
}

/** Test-only teardown. */
export function _resetPlaybackController(): void {
  if (_instance) _instance.dispose();
  _instance = null;
}
