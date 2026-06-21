/**
 * Named event channels. The sampler emits any event whose time `t` falls in
 * the half-open interval (prevTime, currentTime] each tick — guaranteeing
 * exactly-once delivery during normal forward playback at any frame rate.
 */

export interface EventTrack {
  name: string;
  /** Sorted ascending. Times in milliseconds. */
  frames: number[];
}

export type EventListener = (name: string, time: number) => void;

/**
 * Minimal event dispatcher. Owns no state besides listeners — callers pass
 * `(prevTime, currentTime)` to `emitInRange` each frame and the dispatcher
 * scans the provided event tracks. Zero allocations on the hot path.
 */
export class EventEmitter {
  private readonly listeners: EventListener[] = [];

  on(listener: EventListener): void {
    this.listeners.push(listener);
  }

  off(listener: EventListener): void {
    const i = this.listeners.indexOf(listener);
    if (i >= 0) this.listeners.splice(i, 1);
  }

  /**
   * Fire every event in `tracks` whose time lies in (prevTime, currentTime].
   * If `currentTime < prevTime` (e.g. wrap or seek backwards) nothing fires —
   * callers should `seek()` instead to reset cursors.
   */
  emitInRange(tracks: readonly EventTrack[], prevTime: number, currentTime: number): void {
    if (currentTime <= prevTime) return;
    for (let i = 0; i < tracks.length; i++) {
      const t = tracks[i];
      if (t === undefined) continue;
      const frames = t.frames;
      // Tracks are short; linear scan is faster than binary search and keeps
      // us allocation-free.
      for (let k = 0; k < frames.length; k++) {
        const f = frames[k];
        if (f === undefined) continue;
        if (f > prevTime && f <= currentTime) {
          this.dispatch(t.name, f);
        }
      }
    }
  }

  private dispatch(name: string, time: number): void {
    for (let i = 0; i < this.listeners.length; i++) {
      const l = this.listeners[i];
      if (l !== undefined) l(name, time);
    }
  }
}
