/**
 * Serialization helpers for state-machine documents.
 *
 * Two representations are supported:
 *
 *   - **Document form**: the canonical JSON shape used by the editor /
 *     `.s2dproj` file. Every reference is a string id. This is what
 *     `StateMachine` actually is — so document form is just a `StateMachine`
 *     plus a JSON round-trip with light validation.
 *
 *   - **Binary form**: the format-friendly indexed shape. String ids are
 *     replaced with their positional indices in the parent arrays, which is
 *     what the `.s2d` binary file ultimately stores. This shape is *not* used
 *     by the runtime directly; it exists so that `@s2d/format` can pack/unpack
 *     state machines symmetrically.
 *
 * Both serializers are intentionally pure and allocation-heavy — they run at
 * save/load time only, never on the hot path.
 */

import type {
  Condition,
  ConditionGroup,
  Input,
  State,
  StateMachine,
  Transition,
} from './types.js';
import type { BlendTree } from './blend-tree.js';

// ----------------------------------------------------------------------------
// Document form (canonical JSON)
// ----------------------------------------------------------------------------

/**
 * Serialize a `StateMachine` to a plain JSON object. Equivalent to a deep
 * structural copy — included for symmetry with `fromDocument` and so that
 * downstream code has an obvious place to hook custom JSON handling later.
 */
export function toDocument(machine: StateMachine): StateMachine {
  return JSON.parse(JSON.stringify(machine)) as StateMachine;
}

/**
 * Parse a JSON-shaped `StateMachine`. Performs minimal field validation so
 * a corrupt save doesn't silently produce a broken runtime; throws on
 * structural errors. Use `validateMachine` for semantic checks.
 */
export function fromDocument(value: unknown): StateMachine {
  if (typeof value !== 'object' || value === null) {
    throw new Error('state machine: expected object');
  }
  const o = value as Record<string, unknown>;
  if (typeof o.id !== 'string') throw new Error('state machine: missing id');
  if (typeof o.defaultStateId !== 'string') {
    throw new Error('state machine: missing defaultStateId');
  }
  if (!Array.isArray(o.states)) throw new Error('state machine: states must be array');
  if (!Array.isArray(o.transitions)) {
    throw new Error('state machine: transitions must be array');
  }
  if (!Array.isArray(o.inputs)) throw new Error('state machine: inputs must be array');
  if (!Array.isArray(o.blendTrees)) {
    throw new Error('state machine: blendTrees must be array');
  }
  return value as StateMachine;
}

// ----------------------------------------------------------------------------
// Binary / indexed form
// ----------------------------------------------------------------------------

export interface BinaryState {
  id: string;
  name: string;
  /** Animation index, or -1 if this state uses a blend tree. */
  animationIndex: number;
  /** Blend-tree index, or -1 if this state plays a single animation. */
  blendTreeIndex: number;
  loop: boolean;
  speed: number;
}

export interface BinaryTransition {
  id: string;
  fromIndex: number;
  toIndex: number;
  duration: number;
  condition: BinaryConditionGroup;
  interruptible: boolean;
  priority: number;
  offset: number;
}

export interface BinaryCondition {
  inputIndex: number;
  op: Condition['op'];
  value: number;
}

export interface BinaryConditionGroup {
  kind: 'and' | 'or';
  conditions: (BinaryCondition | BinaryConditionGroup)[];
}

export interface BinaryBlendTree1D {
  id: string;
  kind: '1d';
  inputIndex: number;
  nodes: { value: number; animationIndex: number }[];
}

export interface BinaryBlendTree2D {
  id: string;
  kind: '2d';
  inputIndexX: number;
  inputIndexY: number;
  nodes: { x: number; y: number; animationIndex: number }[];
}

export type BinaryBlendTree = BinaryBlendTree1D | BinaryBlendTree2D;

export interface BinaryStateMachine {
  id: string;
  defaultStateIndex: number;
  states: BinaryState[];
  transitions: BinaryTransition[];
  inputs: Input[]; // inputs stay as-is; their indices are the binding
  blendTrees: BinaryBlendTree[];
}

/**
 * Convert string-id `StateMachine` to its indexed binary-friendly form.
 *
 * `animationIds` is the ordered list of animations used by the host scene; we
 * resolve animation ids to indices through it. Animations not present in the
 * list are encoded as `-1` — callers should run `validateMachine` first to
 * surface that case.
 */
export function toBinary(
  machine: StateMachine,
  animationIds: readonly string[],
): BinaryStateMachine {
  const stateIndex = new Map<string, number>();
  machine.states.forEach((s, i) => stateIndex.set(s.id, i));
  const inputIndex = new Map<string, number>();
  machine.inputs.forEach((p, i) => inputIndex.set(p.id, i));
  const animIndex = new Map<string, number>();
  animationIds.forEach((a, i) => animIndex.set(a, i));
  const blendTreeIndex = new Map<string, number>();
  machine.blendTrees.forEach((b, i) => blendTreeIndex.set(b.id, i));

  const states: BinaryState[] = machine.states.map((s) => ({
    id: s.id,
    name: s.name,
    animationIndex: s.animationId === null ? -1 : (animIndex.get(s.animationId) ?? -1),
    blendTreeIndex:
      s.blendTreeId === undefined ? -1 : (blendTreeIndex.get(s.blendTreeId) ?? -1),
    loop: s.loop,
    speed: s.speed,
  }));

  const encodeCondition = (
    g: ConditionGroup | Condition,
  ): BinaryConditionGroup | BinaryCondition => {
    if ((g as ConditionGroup).kind === 'and' || (g as ConditionGroup).kind === 'or') {
      const group = g as ConditionGroup;
      return {
        kind: group.kind,
        conditions: group.conditions.map(encodeCondition),
      };
    }
    const c = g as Condition;
    return {
      inputIndex: inputIndex.get(c.inputId) ?? -1,
      op: c.op,
      value: c.value ?? 0,
    };
  };

  const transitions: BinaryTransition[] = machine.transitions.map((t) => ({
    id: t.id,
    fromIndex: stateIndex.get(t.from) ?? -1,
    toIndex: stateIndex.get(t.to) ?? -1,
    duration: t.duration,
    condition: encodeCondition(t.condition) as BinaryConditionGroup,
    interruptible: t.interruptible,
    priority: t.priority,
    offset: t.offset ?? 0,
  }));

  const blendTrees: BinaryBlendTree[] = machine.blendTrees.map((bt) => {
    if (bt.kind === '1d') {
      return {
        id: bt.id,
        kind: '1d',
        inputIndex: inputIndex.get(bt.inputId) ?? -1,
        nodes: bt.nodes.map((n) => ({
          value: n.value,
          animationIndex: animIndex.get(n.animationId) ?? -1,
        })),
      };
    }
    return {
      id: bt.id,
      kind: '2d',
      inputIndexX: inputIndex.get(bt.inputIdX) ?? -1,
      inputIndexY: inputIndex.get(bt.inputIdY) ?? -1,
      nodes: bt.nodes.map((n) => ({
        x: n.x,
        y: n.y,
        animationIndex: animIndex.get(n.animationId) ?? -1,
      })),
    };
  });

  return {
    id: machine.id,
    defaultStateIndex: stateIndex.get(machine.defaultStateId) ?? 0,
    states,
    transitions,
    inputs: machine.inputs.map((i) => ({ ...i })),
    blendTrees,
  };
}

/**
 * Inverse of `toBinary`. Resolves indices back to string ids using the
 * supplied animation-id list and the machine's own state/input ordering.
 */
export function fromBinary(
  bin: BinaryStateMachine,
  animationIds: readonly string[],
): StateMachine {
  const decodeCondition = (
    g: BinaryConditionGroup | BinaryCondition,
  ): ConditionGroup | Condition => {
    if ((g as BinaryConditionGroup).kind !== undefined) {
      const group = g as BinaryConditionGroup;
      return {
        kind: group.kind,
        conditions: group.conditions.map(decodeCondition),
      };
    }
    const c = g as BinaryCondition;
    return {
      inputId: bin.inputs[c.inputIndex]?.id ?? '',
      op: c.op,
      value: c.value,
    };
  };

  const states: State[] = bin.states.map((s) => {
    const animationId = s.animationIndex < 0 ? null : (animationIds[s.animationIndex] ?? null);
    const out: State = {
      id: s.id,
      name: s.name,
      animationId,
      loop: s.loop,
      speed: s.speed,
    };
    if (s.blendTreeIndex >= 0) {
      const bt = bin.blendTrees[s.blendTreeIndex];
      if (bt !== undefined) out.blendTreeId = bt.id;
    }
    return out;
  });

  const transitions: Transition[] = bin.transitions.map((t) => {
    const fromState = bin.states[t.fromIndex];
    const toState = bin.states[t.toIndex];
    const out: Transition = {
      id: t.id,
      from: fromState?.id ?? '',
      to: toState?.id ?? '',
      duration: t.duration,
      condition: decodeCondition(t.condition) as ConditionGroup,
      interruptible: t.interruptible,
      priority: t.priority,
    };
    if (t.offset !== 0) out.offset = t.offset;
    return out;
  });

  const blendTrees: BlendTree[] = bin.blendTrees.map((bt) => {
    if (bt.kind === '1d') {
      return {
        id: bt.id,
        kind: '1d',
        inputId: bin.inputs[bt.inputIndex]?.id ?? '',
        nodes: bt.nodes.map((n) => ({
          value: n.value,
          animationId: animationIds[n.animationIndex] ?? '',
        })),
      };
    }
    return {
      id: bt.id,
      kind: '2d',
      inputIdX: bin.inputs[bt.inputIndexX]?.id ?? '',
      inputIdY: bin.inputs[bt.inputIndexY]?.id ?? '',
      nodes: bt.nodes.map((n) => ({
        x: n.x,
        y: n.y,
        animationId: animationIds[n.animationIndex] ?? '',
      })),
    };
  });

  return {
    id: bin.id,
    defaultStateId: bin.states[bin.defaultStateIndex]?.id ?? '',
    states,
    transitions,
    inputs: bin.inputs.map((i) => ({ ...i })),
    blendTrees,
  };
}
