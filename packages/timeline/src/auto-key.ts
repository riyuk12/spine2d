/**
 * AutoKeyManager — when enabled, automatically inserts or updates a
 * keyframe at the current playhead time whenever a tracked property's
 * value changes.
 *
 * The manager is value-driven, not event-driven: callers report property
 * snapshots via `sample(snapshot)` (typically once per command commit or
 * once per scrub tick). The manager diffs against the previous snapshot
 * and, for every changed (animationId, trackId) pair, dispatches an
 * `addKeyframe` (if no key exists at the playhead) or `setKeyframeValue`
 * (otherwise) command through the supplied `dispatch` callback.
 *
 * All commands go through `@s2d/document` — the manager does not mutate
 * state directly. Coalescing into a single undo entry is the caller's
 * responsibility (see `coalesce.ts`).
 */

import type {
  AddKeyframePayload,
  Id,
  InterpolationType,
  KeyframeDoc,
  SetKeyframeValuePayload,
} from '@s2d/document';
import { addKeyframe, setKeyframeValue } from '@s2d/document';

/** A single property's current value, keyed by (animationId, trackId). */
export interface PropertySample {
  animationId: Id;
  trackId: Id;
  value: KeyframeDoc['value'];
}

/** Resolver: at the current playhead time, find an existing keyframe (if any). */
export type FindKeyframeAtTime = (
  animationId: Id,
  trackId: Id,
  time: number,
  toleranceSec: number,
) => KeyframeDoc | null;

/** Minimal dispatch surface the manager needs from a DocumentStore. */
export type Dispatch = (
  command:
    | ReturnType<typeof addKeyframe>
    | ReturnType<typeof setKeyframeValue>,
) => unknown;

export interface AutoKeyOptions {
  /** Default interpolation for newly auto-created keyframes. */
  defaultInterpolation?: InterpolationType;
  /** Two values are "equal" if their absolute difference ≤ this. */
  numericEps?: number;
  /** Two times match an existing keyframe if within this tolerance (sec). */
  timeTolerance?: number;
}

function valuesEqual(
  a: KeyframeDoc['value'],
  b: KeyframeDoc['value'],
  eps: number,
): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) <= eps;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const av = a[i];
      const bv = b[i];
      if (typeof av === 'number' && typeof bv === 'number') {
        if (Math.abs(av - bv) > eps) return false;
      } else if (av !== bv) {
        return false;
      }
    }
    return true;
  }
  return false;
}

export class AutoKeyManager {
  private enabled = false;
  /** Map (animationId|trackId) → last seen value. */
  private last = new Map<string, KeyframeDoc['value']>();
  private playheadSec = 0;
  private readonly numericEps: number;
  private readonly timeTolerance: number;
  private readonly defaultInterp: InterpolationType;

  constructor(
    private readonly dispatch: Dispatch,
    private readonly findKeyframe: FindKeyframeAtTime,
    options: AutoKeyOptions = {},
  ) {
    this.numericEps = options.numericEps ?? 1e-6;
    this.timeTolerance = options.timeTolerance ?? 1 / 240; // sub-frame at 240fps
    this.defaultInterp = options.defaultInterpolation ?? 'linear';
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  setPlayhead(timeSec: number): void {
    this.playheadSec = timeSec;
  }

  /** Reset the diff state — call when the document/animation is replaced. */
  reset(): void {
    this.last.clear();
  }

  /**
   * Report a property's current value. If auto-key is on and the value
   * differs from the previous sample, the manager emits a command.
   * Returns true if a command was dispatched.
   */
  sample(snapshot: PropertySample): boolean {
    const key = `${snapshot.animationId}|${snapshot.trackId}`;
    const prev = this.last.get(key);
    this.last.set(key, snapshot.value);

    if (!this.enabled) return false;
    if (prev !== undefined && valuesEqual(prev, snapshot.value, this.numericEps)) {
      return false;
    }

    const existing = this.findKeyframe(
      snapshot.animationId,
      snapshot.trackId,
      this.playheadSec,
      this.timeTolerance,
    );

    if (existing) {
      const payload: SetKeyframeValuePayload = {
        animationId: snapshot.animationId,
        keyframeId: existing.id,
        value: snapshot.value,
      };
      this.dispatch(setKeyframeValue(payload));
    } else {
      const payload: AddKeyframePayload = {
        animationId: snapshot.animationId,
        trackId: snapshot.trackId,
        keyframe: {
          time: this.playheadSec,
          value: snapshot.value,
          interpolation: this.defaultInterp,
        },
      };
      this.dispatch(addKeyframe(payload));
    }
    return true;
  }

  /** Sample a batch — useful when the inspector commits many fields at once. */
  sampleAll(snapshots: readonly PropertySample[]): number {
    let n = 0;
    for (const s of snapshots) if (this.sample(s)) n++;
    return n;
  }
}
