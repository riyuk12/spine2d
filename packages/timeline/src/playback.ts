/**
 * PlaybackController — manages play/pause/loop and advances time via rAF.
 *
 * The controller is a small state machine: { stopped | playing-fwd |
 * playing-bwd | scrubbing }. It does not own the playhead time — the parent
 * timeline does — instead it reports tick deltas through `onTime`. This
 * keeps it trivially testable (inject a fake clock + fake rAF).
 */

export interface PlaybackOptions {
  /** Animation length in seconds. */
  duration: number;
  /** Whether to loop at `loopEnd` back to `loopStart`. */
  loop?: boolean;
  /** Loop region in seconds (defaults to [0, duration]). */
  loopStart?: number;
  loopEnd?: number;
  /** Override for tests: returns ms. */
  now?: () => number;
  /** Override for tests: takes callback, returns handle. */
  raf?: (cb: (t: number) => void) => number;
  caf?: (handle: number) => void;
}

export type PlaybackListener = (time: number, event: PlaybackEvent) => void;

export type PlaybackEvent =
  | { kind: 'play'; direction: 1 | -1 }
  | { kind: 'pause' }
  | { kind: 'stop' }
  | { kind: 'tick'; dt: number }
  | { kind: 'loop' }
  | { kind: 'scrub' };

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
  private time = 0;
  private direction: 1 | -1 = 1;
  private playing = false;
  private rafHandle: number | null = null;
  private lastFrameMs = 0;
  private listeners = new Set<PlaybackListener>();

  duration: number;
  loop: boolean;
  loopStart: number;
  loopEnd: number;

  private readonly now: () => number;
  private readonly raf: (cb: (t: number) => void) => number;
  private readonly caf: (h: number) => void;

  constructor(options: PlaybackOptions) {
    this.duration = options.duration;
    this.loop = options.loop ?? false;
    this.loopStart = options.loopStart ?? 0;
    this.loopEnd = options.loopEnd ?? options.duration;
    this.now = options.now ?? defaultNow;
    this.raf = options.raf ?? defaultRaf;
    this.caf = options.caf ?? defaultCaf;
  }

  subscribe(fn: PlaybackListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  getTime(): number {
    return this.time;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  getDirection(): 1 | -1 {
    return this.direction;
  }

  /** Set time directly (e.g. user clicked the ruler). */
  scrubTo(time: number): void {
    this.time = this.clamp(time);
    this.emit({ kind: 'scrub' });
  }

  setLoopRegion(start: number, end: number): void {
    this.loopStart = Math.max(0, Math.min(start, this.duration));
    this.loopEnd = Math.max(this.loopStart, Math.min(end, this.duration));
  }

  setLoop(loop: boolean): void {
    this.loop = loop;
  }

  setDuration(duration: number): void {
    this.duration = duration;
    if (this.loopEnd > duration) this.loopEnd = duration;
    if (this.loopStart > duration) this.loopStart = duration;
    if (this.time > duration) this.time = duration;
  }

  play(direction: 1 | -1 = 1): void {
    if (this.playing && this.direction === direction) return;
    this.direction = direction;
    this.playing = true;
    this.lastFrameMs = this.now();
    this.emit({ kind: 'play', direction });
    this.schedule();
  }

  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.cancelFrame();
    this.emit({ kind: 'pause' });
  }

  stop(): void {
    this.playing = false;
    this.cancelFrame();
    this.time = this.loop ? this.loopStart : 0;
    this.emit({ kind: 'stop' });
  }

  /** Step forward/back by exactly N frames at the given fps. */
  stepFrames(deltaFrames: number, fps: number): void {
    if (fps <= 0) return;
    const dt = deltaFrames / fps;
    this.time = this.clamp(this.time + dt);
    this.emit({ kind: 'scrub' });
  }

  /**
   * Manually advance — used in tests with a fake clock. Returns the new
   * time. dtSec must be positive; direction is applied internally.
   */
  tick(dtSec: number): number {
    if (!this.playing) return this.time;
    const signedDt = dtSec * this.direction;
    let next = this.time + signedDt;
    let didLoop = false;

    if (this.loop) {
      const lo = this.loopStart;
      const hi = this.loopEnd;
      const span = hi - lo;
      if (span > 0) {
        if (next >= hi) {
          next = lo + ((next - lo) % span);
          didLoop = true;
        } else if (next < lo) {
          next = hi - ((lo - next) % span);
          didLoop = true;
        }
      }
    } else {
      if (next >= this.duration) {
        next = this.duration;
        this.playing = false;
        this.cancelFrame();
      } else if (next < 0) {
        next = 0;
        this.playing = false;
        this.cancelFrame();
      }
    }

    this.time = next;
    this.emit({ kind: 'tick', dt: signedDt });
    if (didLoop) this.emit({ kind: 'loop' });
    if (!this.playing) this.emit({ kind: 'pause' });
    return this.time;
  }

  private schedule(): void {
    if (!this.playing) return;
    this.rafHandle = this.raf((tMs) => {
      this.rafHandle = null;
      const last = this.lastFrameMs;
      this.lastFrameMs = tMs;
      const dt = (tMs - last) / 1000;
      if (dt > 0) this.tick(dt);
      if (this.playing) this.schedule();
    });
  }

  private cancelFrame(): void {
    if (this.rafHandle != null) {
      this.caf(this.rafHandle);
      this.rafHandle = null;
    }
  }

  private clamp(t: number): number {
    if (t < 0) return 0;
    if (t > this.duration) return this.duration;
    return t;
  }

  private emit(ev: PlaybackEvent): void {
    for (const l of this.listeners) l(this.time, ev);
  }

  /** Tear down — cancels pending rAF. */
  dispose(): void {
    this.cancelFrame();
    this.listeners.clear();
    this.playing = false;
  }
}
