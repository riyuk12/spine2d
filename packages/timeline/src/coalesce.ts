/**
 * Coalescing helper for rapid drag updates.
 *
 * During a drag (retiming a keyframe, dragging a tangent handle, scrubbing
 * the playhead while auto-key is on, ...) we emit many incremental commands
 * — each `setKeyframeValue` is a single mouse-move tick. Without coalescing
 * the undo stack would record dozens of entries for one user gesture.
 *
 * `Coalescer` collects updates by `key`, fires them through a callback that
 * is debounced via rAF, and exposes `begin()` / `end()` so the caller can
 * mark gesture boundaries (these can also be used by undo-stack consumers
 * to merge entries with matching `coalesceKey`).
 */

export type CoalesceFlush<T> = (key: string, latest: T) => void;

export interface CoalescerOptions {
  /**
   * Schedule function — defaults to `requestAnimationFrame` if available,
   * otherwise `setTimeout(fn, 16)`. Tests inject a synchronous scheduler.
   */
  schedule?: (cb: () => void) => number;
  cancel?: (handle: number) => void;
}

const defaultSchedule: (cb: () => void) => number =
  typeof requestAnimationFrame !== 'undefined'
    ? (cb) => requestAnimationFrame(cb)
    : (cb) => setTimeout(cb, 16) as unknown as number;

const defaultCancel: (handle: number) => void =
  typeof cancelAnimationFrame !== 'undefined'
    ? (h) => cancelAnimationFrame(h)
    : (h) => clearTimeout(h as unknown as ReturnType<typeof setTimeout>);

export class Coalescer<T> {
  private pending = new Map<string, T>();
  private rafHandle: number | null = null;
  private gestureDepth = 0;
  private readonly schedule: (cb: () => void) => number;
  private readonly cancel: (handle: number) => void;

  constructor(
    private readonly onFlush: CoalesceFlush<T>,
    options: CoalescerOptions = {},
  ) {
    this.schedule = options.schedule ?? defaultSchedule;
    this.cancel = options.cancel ?? defaultCancel;
  }

  /** Mark the start of a user gesture (e.g. pointerdown on a keyframe). */
  begin(): void {
    this.gestureDepth++;
  }

  /** Mark the end of a gesture — forces a synchronous flush. */
  end(): void {
    if (this.gestureDepth > 0) this.gestureDepth--;
    this.flushNow();
  }

  /** True if `begin()` has been called more times than `end()`. */
  inGesture(): boolean {
    return this.gestureDepth > 0;
  }

  /** Queue an update for `key`; only the latest value per key survives. */
  push(key: string, value: T): void {
    this.pending.set(key, value);
    if (this.rafHandle == null) {
      this.rafHandle = this.schedule(() => {
        this.rafHandle = null;
        this.flushNow();
      });
    }
  }

  /** Immediately flush all pending updates. */
  flushNow(): void {
    if (this.rafHandle != null) {
      this.cancel(this.rafHandle);
      this.rafHandle = null;
    }
    if (!this.pending.size) return;
    const entries = [...this.pending.entries()];
    this.pending.clear();
    for (const [k, v] of entries) this.onFlush(k, v);
  }

  /** Drop all pending updates without firing. */
  discard(): void {
    if (this.rafHandle != null) {
      this.cancel(this.rafHandle);
      this.rafHandle = null;
    }
    this.pending.clear();
  }
}
