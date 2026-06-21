/**
 * StateMachineRuntime — drives a `StateMachine` definition against an
 * `AnimationMixer`.
 *
 * Tick lifecycle (per `tick(dt)`):
 *
 *   1. Advance the timer for the current state and the active crossfade (if any).
 *   2. Evaluate every outgoing transition from `currentState` in priority
 *      order. The first whose condition group passes wins:
 *        - If it has zero duration, the switch is instantaneous.
 *        - Otherwise a crossfade is started against the mixer.
 *   3. If the active state hosts a blend tree, re-evaluate it and forward the
 *      new (animationId, weight) set to the mixer.
 *   4. Auto-consume triggers: every trigger flag is cleared at the end of the
 *      tick whether it caused a transition or not. (Triggers that were
 *      consumed by firing a transition are already cleared earlier.)
 *
 * Allocation policy: scratch arrays are allocated once at construction and
 * reused across ticks. The only allocation that can happen inside `tick()` is
 * when a state hosts a blend tree that grows beyond the previous tick's node
 * count, in which case the scratch `BlendResult` arrays grow naturally
 * through `Array.prototype.push` — they are never shrunk so amortized cost
 * tends to zero.
 *
 * Mixer integration: the runtime owns up to two mixer layers, "primary"
 * (current state) and "fade" (target state during crossfade). When the
 * crossfade completes the primary handle is updated to point at what was the
 * fade layer and the previous primary is removed. Blend trees occupy a
 * variable set of layers; the runtime tracks how many it currently owns.
 */

import type { AnimationMixer } from '@s2d/animation';
import type { AnimationSampler } from '@s2d/animation';

import {
  evaluateBlendTree1D,
  evaluateBlendTree2D,
  type BlendResult,
  type BlendTree,
  type BlendTree1D,
  type BlendTree2D,
} from './blend-tree.js';
import { evaluateGroup, forEachLeafCondition, inputIndexMap } from './conditions.js';
import {
  InputType,
  type InputValues,
  type State,
  type StateMachine,
  type Transition,
} from './types.js';

/**
 * Caller-supplied factory: given an animation id, produce a fresh
 * AnimationSampler bound to that animation. The runtime calls this each time
 * it needs to push a new layer onto the mixer. Returning `null` signals an
 * unknown id (the runtime will silently skip that layer).
 */
export type SamplerFactory = (animationId: string) => AnimationSampler | null;

/**
 * Public read-only view of a state machine's mutable runtime state. Useful
 * for editor inspectors / debug overlays.
 */
export interface RuntimeSnapshot {
  currentStateId: string;
  previousStateId: string | null;
  transitionTime: number;
  transitionDuration: number;
  inCrossfade: boolean;
}

interface BlendTreeIndex {
  byId: Map<string, BlendTree>;
}

interface ActiveLayer {
  /** Mixer layer id, or -1 when this slot is unused. */
  id: number;
  /** Animation id powering this layer, for diffing across ticks. */
  animationId: string;
}

export class StateMachineRuntime {
  readonly machine: StateMachine;
  readonly mixer: AnimationMixer;
  readonly factory: SamplerFactory;

  /** Cached `inputId → index` lookup, built once. */
  readonly inputMap: Map<string, number>;

  /** Cached `stateId → State` lookup. */
  private readonly stateMap: Map<string, State>;

  /** Cached outgoing transitions per state, pre-sorted by descending priority. */
  private readonly outgoing: Map<string, Transition[]>;

  /** Cached `blendTreeId → BlendTree` lookup. */
  private readonly blendTrees: BlendTreeIndex;

  /** Mutable runtime input state. */
  readonly inputs: InputValues;

  private _currentStateId: string;
  private _previousStateId: string | null = null;
  private _transitionTime = 0;
  private _transitionDuration = 0;
  private _inCrossfade = false;

  /** Mixer-layer ownership for the "currently fully active" state. */
  private primary: ActiveLayer[] = [];
  /** Mixer-layer ownership for the state being faded in. */
  private fade: ActiveLayer[] = [];

  /** Pre-allocated scratch for blend-tree evaluation. */
  private readonly blendScratch: BlendResult = { animationIds: [], weights: [] };

  /**
   * @param machine          the state-machine definition
   * @param mixer            the mixer the runtime drives
   * @param samplerFactory   produces an AnimationSampler for each animation id
   */
  constructor(
    machine: StateMachine,
    mixer: AnimationMixer,
    samplerFactory: SamplerFactory,
  ) {
    this.machine = machine;
    this.mixer = mixer;
    this.factory = samplerFactory;

    this.inputMap = inputIndexMap(machine);
    this.inputs = {
      values: new Float32Array(machine.inputs.length),
      triggers: new Uint8Array(machine.inputs.length),
    };
    for (let i = 0; i < machine.inputs.length; i++) {
      const input = machine.inputs[i]!;
      if (input.type === InputType.Trigger) {
        this.inputs.values[i] = 0;
      } else {
        this.inputs.values[i] = input.defaultValue;
      }
    }

    this.stateMap = new Map();
    for (const s of machine.states) this.stateMap.set(s.id, s);

    this.outgoing = new Map();
    for (const s of machine.states) this.outgoing.set(s.id, []);
    for (const t of machine.transitions) {
      const list = this.outgoing.get(t.from);
      if (list) list.push(t);
    }
    for (const list of this.outgoing.values()) {
      list.sort((a, b) => b.priority - a.priority);
    }

    const trees = new Map<string, BlendTree>();
    for (const bt of machine.blendTrees) trees.set(bt.id, bt);
    this.blendTrees = { byId: trees };

    this._currentStateId = machine.defaultStateId;
    this.enterState(machine.defaultStateId);
  }

  // ---- public read-only state ----

  get currentStateId(): string {
    return this._currentStateId;
  }
  get previousStateId(): string | null {
    return this._previousStateId;
  }
  get transitionTime(): number {
    return this._transitionTime;
  }
  get transitionDuration(): number {
    return this._transitionDuration;
  }
  get inCrossfade(): boolean {
    return this._inCrossfade;
  }

  snapshot(): RuntimeSnapshot {
    return {
      currentStateId: this._currentStateId,
      previousStateId: this._previousStateId,
      transitionTime: this._transitionTime,
      transitionDuration: this._transitionDuration,
      inCrossfade: this._inCrossfade,
    };
  }

  // ---- input setters ----

  /**
   * Set an input by name. Booleans should be passed as 0/1 (any non-zero
   * counts as true). Triggers ignore `value` — calling `setInput` on a
   * trigger always raises its fire flag for the next tick.
   *
   * Unknown names are silently ignored. Use `validateMachine` to catch typos
   * at edit time.
   */
  setInput(name: string, value: number | boolean): void {
    const input = this.findInputByName(name);
    if (input === null) return;
    const idx = this.inputMap.get(input.id);
    if (idx === undefined) return;
    if (input.type === InputType.Trigger) {
      this.inputs.triggers[idx] = 1;
      // Triggers expose .values as 1 while pending so `true` conditions can
      // observe them too if authors prefer that style.
      this.inputs.values[idx] = 1;
    } else if (input.type === InputType.Bool) {
      const v = typeof value === 'boolean' ? (value ? 1 : 0) : value !== 0 ? 1 : 0;
      this.inputs.values[idx] = v;
    } else {
      this.inputs.values[idx] = typeof value === 'boolean' ? (value ? 1 : 0) : value;
    }
  }

  /** Variant of `setInput` that takes the input id rather than name. */
  setInputById(id: string, value: number | boolean): void {
    const idx = this.inputMap.get(id);
    if (idx === undefined) return;
    const input = this.machine.inputs[idx];
    if (input === undefined) return;
    if (input.type === InputType.Trigger) {
      this.inputs.triggers[idx] = 1;
      this.inputs.values[idx] = 1;
    } else if (input.type === InputType.Bool) {
      const v = typeof value === 'boolean' ? (value ? 1 : 0) : value !== 0 ? 1 : 0;
      this.inputs.values[idx] = v;
    } else {
      this.inputs.values[idx] = typeof value === 'boolean' ? (value ? 1 : 0) : value;
    }
  }

  /**
   * Manually clear a trigger flag without ticking. Rarely useful; mostly an
   * escape hatch for the editor.
   */
  clearTrigger(id: string): void {
    const idx = this.inputMap.get(id);
    if (idx === undefined) return;
    this.inputs.triggers[idx] = 0;
    const input = this.machine.inputs[idx];
    if (input?.type === InputType.Trigger) {
      this.inputs.values[idx] = 0;
    }
  }

  private findInputByName(name: string) {
    for (const i of this.machine.inputs) {
      if (i.name === name || i.id === name) return i;
    }
    return null;
  }

  // ---- tick ----

  /**
   * Advance the state machine by `dt` ms. Order is:
   *   1. advance crossfade clock
   *   2. evaluate transitions (priority desc), fire the first match
   *   3. refresh blend-tree weights if the current state hosts one
   *   4. clear all trigger flags
   */
  tick(dt: number): void {
    // 1. Advance crossfade clock.
    if (this._inCrossfade) {
      this._transitionTime += dt;
      if (this._transitionTime >= this._transitionDuration) {
        this.completeCrossfade();
      }
    }

    // 2. Evaluate outgoing transitions. We only fire when not mid-crossfade,
    //    unless the current transition was marked interruptible.
    if (!this._inCrossfade || this.isCurrentTransitionInterruptible()) {
      const list = this.outgoing.get(this._currentStateId);
      if (list !== undefined) {
        for (let i = 0; i < list.length; i++) {
          const tr = list[i]!;
          if (evaluateGroup(tr.condition, this.inputs, this.inputMap)) {
            this.consumeTriggers(tr);
            this.fireTransition(tr);
            break;
          }
        }
      }
    }

    // 3. Blend-tree refresh for the active state.
    this.refreshBlendTree(this._currentStateId, /*targetLayerSet*/ 'primary');
    if (this._inCrossfade) {
      this.refreshBlendTree(this.fadeStateId(), 'fade');
    }

    // 4. Auto-consume triggers (any still set after this tick fade out).
    const tg = this.inputs.triggers;
    const vals = this.inputs.values;
    for (let i = 0; i < tg.length; i++) {
      if (tg[i] !== 0) {
        tg[i] = 0;
        const input = this.machine.inputs[i];
        if (input?.type === InputType.Trigger) vals[i] = 0;
      }
    }
  }

  /**
   * Snap the runtime into a particular state without crossfade. Useful for
   * editor preview/jump or to recover from a malformed run.
   */
  forceState(stateId: string): void {
    if (!this.stateMap.has(stateId)) return;
    // Tear down any current layers.
    this.removeLayers(this.primary);
    this.removeLayers(this.fade);
    this._inCrossfade = false;
    this._transitionTime = 0;
    this._transitionDuration = 0;
    this._previousStateId = null;
    this._currentStateId = stateId;
    this.enterState(stateId);
  }

  // ---- internal: state entry / crossfade ----

  private fadeStateId(): string {
    // While in a crossfade `_currentStateId` is the target (next) state and
    // `_previousStateId` is the one fading out.
    return this._currentStateId;
  }

  private isCurrentTransitionInterruptible(): boolean {
    if (this._previousStateId === null) return true;
    const list = this.outgoing.get(this._previousStateId);
    if (list === undefined) return true;
    for (const t of list) {
      if (t.to === this._currentStateId) return t.interruptible;
    }
    return true;
  }

  /**
   * Identify any trigger leaves referenced in a transition's condition and
   * clear them — they were consumed by the firing of that transition.
   */
  private consumeTriggers(tr: Transition): void {
    forEachLeafCondition(tr.condition, (c) => {
      if (c.op !== 'fired') return;
      const idx = this.inputMap.get(c.inputId);
      if (idx === undefined) return;
      this.inputs.triggers[idx] = 0;
      const input = this.machine.inputs[idx];
      if (input?.type === InputType.Trigger) this.inputs.values[idx] = 0;
    });
  }

  private fireTransition(tr: Transition): void {
    const targetState = this.stateMap.get(tr.to);
    if (targetState === undefined) return;

    if (tr.duration <= 0) {
      // Instantaneous: drop old layers, swap in new ones.
      this.removeLayers(this.primary);
      this.removeLayers(this.fade);
      this._previousStateId = this._currentStateId;
      this._currentStateId = tr.to;
      this._inCrossfade = false;
      this._transitionTime = 0;
      this._transitionDuration = 0;
      this.enterState(tr.to);
      return;
    }

    // If we're already in a crossfade and we get interrupted, collapse the
    // current fade into a fresh primary layer set so the new crossfade starts
    // from a clean state.
    if (this._inCrossfade) {
      this.removeLayers(this.primary);
      this.primary = this.fade;
      this.fade = [];
      // Promote primary weights back to 1.
      for (const l of this.primary) {
        this.mixer.setWeight(l.id, 1);
      }
    }

    this._previousStateId = this._currentStateId;
    this._currentStateId = tr.to;
    this._inCrossfade = true;
    this._transitionTime = 0;
    this._transitionDuration = tr.duration;

    // Spawn fade-in layers for the new state at weight 0, fading to 1.
    this.fade = this.spawnLayersForState(targetState, /*initialWeight*/ 0);
    for (const l of this.fade) {
      this.mixer.fadeTo(l.id, 1, tr.duration);
    }
    // Fade out primary.
    for (const l of this.primary) {
      this.mixer.fadeTo(l.id, 0, tr.duration);
    }

    // Optional target-time offset.
    if (tr.offset !== undefined && tr.offset !== 0) {
      for (const l of this.fade) {
        this.mixer.setTime(l.id, tr.offset);
      }
    }
  }

  private completeCrossfade(): void {
    // Remove the outgoing primary layers.
    this.removeLayers(this.primary);
    this.primary = this.fade;
    this.fade = [];
    for (const l of this.primary) {
      this.mixer.setWeight(l.id, 1);
    }
    this._previousStateId = null;
    this._inCrossfade = false;
    this._transitionTime = 0;
    this._transitionDuration = 0;
  }

  private enterState(stateId: string): void {
    const state = this.stateMap.get(stateId);
    if (state === undefined) return;
    this.primary = this.spawnLayersForState(state, /*initialWeight*/ 1);
  }

  private spawnLayersForState(state: State, initialWeight: number): ActiveLayer[] {
    const layers: ActiveLayer[] = [];

    // Case A: single animation state.
    if (state.animationId !== null && state.blendTreeId === undefined) {
      const sampler = this.factory(state.animationId);
      if (sampler === null) return layers;
      const id = this.mixer.addLayer(sampler, initialWeight);
      this.mixer.setSpeed(id, state.speed);
      layers.push({ id, animationId: state.animationId });
      return layers;
    }

    // Case B: blend tree state.
    if (state.blendTreeId !== undefined) {
      const tree = this.blendTrees.byId.get(state.blendTreeId);
      if (tree === undefined) return layers;
      const result = this.evaluateBlendTree(tree, this.blendScratch);
      for (let i = 0; i < result.animationIds.length; i++) {
        const animId = result.animationIds[i]!;
        const w = result.weights[i]! * initialWeight;
        const sampler = this.factory(animId);
        if (sampler === null) continue;
        const id = this.mixer.addLayer(sampler, w);
        this.mixer.setSpeed(id, state.speed);
        layers.push({ id, animationId: animId });
      }
      return layers;
    }

    return layers;
  }

  private refreshBlendTree(stateId: string, which: 'primary' | 'fade'): void {
    const state = this.stateMap.get(stateId);
    if (state === undefined) return;
    if (state.blendTreeId === undefined) return;
    const tree = this.blendTrees.byId.get(state.blendTreeId);
    if (tree === undefined) return;

    const layers = which === 'primary' ? this.primary : this.fade;
    const result = this.evaluateBlendTree(tree, this.blendScratch);

    // Decide envelope: when in a crossfade and this is the fading-in target,
    // the per-layer envelope is whatever the mixer's fade has already produced
    // — so we just renormalize the relative weights and let the mixer keep
    // doing its fade. For the primary set the envelope is 1.
    // We update layer weights in-place where animationIds line up; new ids
    // are added; stale ones removed.

    // Quick path: same set of animations, same order.
    let sameSet = layers.length === result.animationIds.length;
    if (sameSet) {
      for (let i = 0; i < layers.length; i++) {
        if (layers[i]!.animationId !== result.animationIds[i]) {
          sameSet = false;
          break;
        }
      }
    }

    if (sameSet) {
      for (let i = 0; i < layers.length; i++) {
        // Setting weight via setWeight cancels any in-flight fade. To preserve
        // crossfade envelope on the fade side we only call setWeight on the
        // primary side. For the fade side we instead update via fadeTo with
        // 0 duration, which our mixer interprets as immediate.
        if (which === 'primary' && !this._inCrossfade) {
          this.mixer.setWeight(layers[i]!.id, result.weights[i]!);
        } else if (which === 'primary' && this._inCrossfade) {
          // The fading-out primary keeps its mixer-managed envelope; just
          // re-balance the internal blend by re-normalizing through fadeTo.
          // We don't have a way to read current envelope; skip mutating.
        } else {
          // fade side: leave envelope to mixer's fade.
        }
      }
      return;
    }

    // Different set: rebuild. We tear down and respawn for simplicity. This
    // is rare (blend-tree topology only changes when the input crosses a
    // node boundary in 1D, or changes triangle in 2D).
    this.removeLayers(layers);
    const replacement: ActiveLayer[] = [];
    const envelope = which === 'primary' && !this._inCrossfade ? 1 : 0;
    for (let i = 0; i < result.animationIds.length; i++) {
      const animId = result.animationIds[i]!;
      const sampler = this.factory(animId);
      if (sampler === null) continue;
      const w = result.weights[i]! * envelope;
      const id = this.mixer.addLayer(sampler, w);
      this.mixer.setSpeed(id, state.speed);
      replacement.push({ id, animationId: animId });
      if (which === 'fade') {
        // Resume the crossfade for the freshly-spawned layer.
        const remaining = Math.max(0, this._transitionDuration - this._transitionTime);
        this.mixer.fadeTo(id, result.weights[i]!, remaining);
      }
    }
    if (which === 'primary') this.primary = replacement;
    else this.fade = replacement;
  }

  private evaluateBlendTree(tree: BlendTree, out: BlendResult): BlendResult {
    if (tree.kind === '1d') {
      const t = tree as BlendTree1D;
      const idx = this.inputMap.get(t.inputId);
      const v = idx === undefined ? 0 : (this.inputs.values[idx] ?? 0);
      return evaluateBlendTree1D(t, v, out);
    }
    const t = tree as BlendTree2D;
    const xi = this.inputMap.get(t.inputIdX);
    const yi = this.inputMap.get(t.inputIdY);
    const x = xi === undefined ? 0 : (this.inputs.values[xi] ?? 0);
    const y = yi === undefined ? 0 : (this.inputs.values[yi] ?? 0);
    return evaluateBlendTree2D(t, x, y, out);
  }

  private removeLayers(layers: ActiveLayer[]): void {
    // Remove in descending order so splice doesn't shift earlier indices.
    const sorted = layers.slice().sort((a, b) => b.id - a.id);
    for (const l of sorted) {
      this.mixer.removeLayer(l.id);
    }
    layers.length = 0;
  }
}
