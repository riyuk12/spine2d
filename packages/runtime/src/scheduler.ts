// rAF-driven frame scheduler decoupled from the Player so it can be
// unit-tested without a DOM. The scheduler is responsible only for the
// timing loop — it does not know about state, posing, or rendering.

export type FrameCallback = (deltaMs: number, nowMs: number) => void;

/** Caps the delta passed to the callback. Prevents spiral-of-death after a tab unfreeze. */
const MAX_DELTA_MS = 250;

export interface FrameSchedulerHostBindings {
  /**
   * Schedule a frame. Implementations should return a token usable with
   * `cancel`. Defaults to `requestAnimationFrame` when omitted.
   */
  request?: (cb: (t: number) => void) => number;
  cancel?: (token: number) => void;
  /** Defaults to `performance.now()` (or `Date.now()` in Node). */
  now?: () => number;
}

const defaultRequest =
  typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame.bind(globalThis)
    : (cb: (t: number) => void) => setTimeout(() => cb(Date.now()), 16) as unknown as number;
const defaultCancel =
  typeof cancelAnimationFrame === 'function'
    ? cancelAnimationFrame.bind(globalThis)
    : (id: number) => clearTimeout(id as unknown as ReturnType<typeof setTimeout>);
const defaultNow =
  typeof performance !== 'undefined' && performance.now
    ? () => performance.now()
    : () => Date.now();

export class FrameScheduler {
  private _cb: FrameCallback;
  private _request: (cb: (t: number) => void) => number;
  private _cancel: (token: number) => void;
  private _now: () => number;
  private _token = 0;
  private _running = false;
  private _last = 0;

  constructor(cb: FrameCallback, host: FrameSchedulerHostBindings = {}) {
    this._cb = cb;
    this._request = host.request ?? defaultRequest;
    this._cancel = host.cancel ?? defaultCancel;
    this._now = host.now ?? defaultNow;
  }

  get running(): boolean {
    return this._running;
  }

  start(): void {
    if (this._running) return;
    this._running = true;
    this._last = this._now();
    this._schedule();
  }

  stop(): void {
    if (!this._running) return;
    this._running = false;
    if (this._token) {
      this._cancel(this._token);
      this._token = 0;
    }
  }

  /** Manual tick — useful in tests and for callers driving their own loop. */
  tick(deltaMs?: number): void {
    const now = this._now();
    const dt = deltaMs ?? Math.min(MAX_DELTA_MS, now - this._last);
    this._last = now;
    this._cb(dt, now);
  }

  private _schedule(): void {
    this._token = this._request((t) => this._frame(t));
  }

  private _frame(t: number): void {
    if (!this._running) return;
    const dt = Math.min(MAX_DELTA_MS, t - this._last);
    this._last = t;
    this._cb(dt, t);
    if (this._running) this._schedule();
  }
}
