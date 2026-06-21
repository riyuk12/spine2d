/**
 * Core type definitions for `@s2d/state-machine`.
 *
 * Conventions:
 *   - All references between entities are by **string id**. The runtime builds
 *     index maps (`inputIndexMap`, etc.) at construction time so that hot-path
 *     lookups are O(1).
 *   - Durations are in **milliseconds**, matching the animation package.
 *   - `Input.defaultValue` covers all three input kinds:
 *       Bool    → 0 or 1
 *       Number  → any float
 *       Trigger → ignored at runtime; triggers always default to "not fired".
 *   - Triggers are **edge-triggered**: setting one to true causes it to fire
 *     at the next `tick()`; if no transition consumes it, the runtime
 *     auto-clears it after that tick.
 */

import type { BlendTree } from './blend-tree.js';

export enum InputType {
  Bool = 0,
  Number = 1,
  Trigger = 2,
}

export interface Input {
  /** Stable identifier used by transitions and blend trees. */
  id: string;
  /** Human-readable name (shown in editor UI). */
  name: string;
  type: InputType;
  /** Default numeric value. For Bool, 0 = false, !=0 = true. Triggers ignore. */
  defaultValue: number;
}

/**
 * Mutable runtime state for all inputs of one machine.
 *
 *  - `values[i]`   stores the current value of input `i` (Bool stored as 0/1).
 *  - `triggers[i]` is non-zero when input `i` is a Trigger that has been
 *    set this frame and not yet consumed. For non-trigger inputs the slot is
 *    unused (always 0).
 *
 * We use a `Uint8Array` for triggers rather than a bitset because the storage
 * cost is negligible (one byte per input) and direct indexing is simpler and
 * faster than mask/shift on the hot path.
 */
export interface InputValues {
  values: Float32Array;
  triggers: Uint8Array;
}

/**
 * One leaf comparison in a transition condition.
 *
 *  - `eq`/`neq`/`gt`/`gte`/`lt`/`lte` use `value` against an input's numeric
 *    value.
 *  - `true`/`false` are Bool shortcuts (no `value` needed).
 *  - `fired`  is the Trigger predicate; matches iff the trigger flag is set
 *    on this tick.
 */
export interface Condition {
  inputId: string;
  op: 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'true' | 'false' | 'fired';
  value?: number;
}

/**
 * Boolean tree of conditions. Either every child must pass (`and`) or any one
 * must (`or`). Empty AND groups evaluate to `true`, empty OR groups to
 * `false`, matching standard short-circuit semantics.
 */
export interface ConditionGroup {
  kind: 'and' | 'or';
  conditions: (Condition | ConditionGroup)[];
}

/**
 * A state plays either a single animation (when `animationId` is non-null and
 * `blendTreeId` is undefined) or a blend tree (when `animationId` is null and
 * `blendTreeId` references a `BlendTree`).
 *
 * `loop` and `speed` are advisory — the runtime forwards them to the mixer.
 */
export interface State {
  id: string;
  name: string;
  animationId: string | null;
  blendTreeId?: string;
  loop: boolean;
  speed: number;
}

/**
 * Directed edge from one state to another. The condition group is evaluated
 * each tick; if it passes a crossfade begins. Higher-priority transitions are
 * evaluated first so that they win ties when multiple conditions are true on
 * the same tick.
 */
export interface Transition {
  id: string;
  from: string;
  to: string;
  /** Crossfade duration in ms. 0 means instantaneous switch. */
  duration: number;
  condition: ConditionGroup;
  /** Whether this transition can be interrupted by another transition mid-crossfade. */
  interruptible: boolean;
  /** Sort key — higher wins when multiple transitions fire on the same tick. */
  priority: number;
  /** Optional ms offset to start the target state's playhead at. */
  offset?: number;
}

/**
 * Authoring representation of a full state machine. Pure data: no mutable
 * runtime state lives here. Pass one into `StateMachineRuntime` to drive it.
 */
export interface StateMachine {
  id: string;
  defaultStateId: string;
  states: State[];
  transitions: Transition[];
  inputs: Input[];
  blendTrees: BlendTree[];
}
