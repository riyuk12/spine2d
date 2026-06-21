/**
 * State machine commands.
 */

import { defineCommand } from '../command.js';
import { newId } from '../ids.js';
import type {
  ConditionGroup,
  Id,
  InputDoc,
  InputKind,
  StateDoc,
  TransitionDoc,
} from '../types.js';

export interface AddStatePayload {
  id?: Id;
  name: string;
  animationId?: Id | null;
  speed?: number;
  loop?: boolean;
}

export const addState = defineCommand<AddStatePayload>({
  type: 'sm/addState',
  apply(draft, payload) {
    const id = payload.id ?? newId();
    const state: StateDoc = {
      id,
      name: payload.name,
      animationId: payload.animationId ?? null,
      speed: payload.speed ?? 1,
      loop: payload.loop ?? true,
    };
    draft.stateMachine.states[id] = state;
    if (draft.stateMachine.initialStateId === null) {
      draft.stateMachine.initialStateId = id;
    }
  },
});

export interface AddTransitionPayload {
  id?: Id;
  fromStateId: Id;
  toStateId: Id;
  duration?: number;
  interruptible?: boolean;
  conditions?: ConditionGroup;
}

export const addTransition = defineCommand<AddTransitionPayload>({
  type: 'sm/addTransition',
  apply(draft, payload) {
    const id = payload.id ?? newId();
    const t: TransitionDoc = {
      id,
      fromStateId: payload.fromStateId,
      toStateId: payload.toStateId,
      duration: payload.duration ?? 0.2,
      interruptible: payload.interruptible ?? true,
      conditions: payload.conditions ?? { combinator: 'all', conditions: [] },
    };
    draft.stateMachine.transitions[id] = t;
  },
});

export interface SetInputPayload {
  id?: Id;
  name: string;
  kind: InputKind;
  defaultValue: number | boolean;
  min?: number;
  max?: number;
}

/**
 * Adds-or-updates an input by name. Idempotent — keeps the same ID when
 * editing an existing input so transitions referencing it stay valid.
 */
export const setInput = defineCommand<SetInputPayload>({
  type: 'sm/setInput',
  apply(draft, payload) {
    let existingId: Id | undefined;
    if (payload.id && draft.stateMachine.inputs[payload.id]) {
      existingId = payload.id;
    } else {
      for (const [iid, inp] of Object.entries(draft.stateMachine.inputs)) {
        if (inp.name === payload.name) {
          existingId = iid;
          break;
        }
      }
    }
    const id = existingId ?? payload.id ?? newId();
    const input: InputDoc = {
      id,
      name: payload.name,
      kind: payload.kind,
      defaultValue: payload.defaultValue,
      ...(payload.min !== undefined ? { min: payload.min } : {}),
      ...(payload.max !== undefined ? { max: payload.max } : {}),
    };
    draft.stateMachine.inputs[id] = input;
  },
});
