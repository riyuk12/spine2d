// Adaptive frame-skip controller. The runtime calls `record(frameMs)` at the
// end of every frame and `shouldSkip(priority)` when deciding whether to do
// optional work. We deliberately ONLY skip simulation work — rendering is
// always done so the user sees a smooth-ish picture even when the CPU is
// behind on the sim.

export type Priority =
  /** Off-screen / occluded element animation. Drop first. */
  | 'offscreen-anim'
  /** State-machine blend-tree re-evaluation. Drop at half rate. */
  | 'blend-tree'
  /** Animation event dispatch (cosmetic only — they will catch up). */
  | 'events';

const RING_SIZE = 60;
const DEFAULT_BUDGET_MS = 16;

export class PerfGuard {
  private _buf = new Float32Array(RING_SIZE);
  private _idx = 0;
  private _count = 0;
  private _frame = 0;
  private _budget: number;
  /** Running EMA of frame time — cheaper than a full average each query. */
  private _ema = 16;

  constructor(budgetMs = DEFAULT_BUDGET_MS) {
    this._budget = budgetMs;
  }

  /** Returns the running EMA of recent frame times (ms). */
  get averageMs(): number {
    return this._ema;
  }

  /** Total samples recorded so far (caps at RING_SIZE for read). */
  get sampleCount(): number {
    return this._count;
  }

  record(frameMs: number): void {
    this._buf[this._idx] = frameMs;
    this._idx = (this._idx + 1) % RING_SIZE;
    if (this._count < RING_SIZE) this._count++;
    // α = 0.1 → trails a ~10-frame window without ringing.
    this._ema = this._ema * 0.9 + frameMs * 0.1;
    this._frame++;
  }

  /**
   * Should the caller skip work tagged with `priority` this frame?
   * The decision is driven by the EMA so a single jitter spike does not
   * stutter the simulation.
   */
  shouldSkip(priority: Priority): boolean {
    const over = this._ema > this._budget;
    const wayOver = this._ema > this._budget * 1.5;
    if (!over) return false;
    switch (priority) {
      case 'offscreen-anim':
        // Always skip offscreen sim once we are over budget.
        return true;
      case 'blend-tree':
        // Half-rate while over, full skip while way over.
        return wayOver || (this._frame & 1) === 0;
      case 'events':
        // Only when we are way over budget — events are user-facing.
        return wayOver;
    }
  }

  reset(): void {
    this._idx = 0;
    this._count = 0;
    this._frame = 0;
    this._ema = this._budget;
  }
}
