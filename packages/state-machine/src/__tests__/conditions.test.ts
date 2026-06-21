import { describe, expect, it } from 'vitest';

import { evaluateCondition, evaluateGroup, inputIndexMap } from '../conditions.js';
import { InputType, type ConditionGroup, type InputValues, type StateMachine } from '../types.js';

function makeMachine(): StateMachine {
  return {
    id: 'm',
    defaultStateId: 's0',
    states: [],
    transitions: [],
    inputs: [
      { id: 'i_walk', name: 'isWalking', type: InputType.Bool, defaultValue: 0 },
      { id: 'i_speed', name: 'speed', type: InputType.Number, defaultValue: 0 },
      { id: 'i_jump', name: 'jump', type: InputType.Trigger, defaultValue: 0 },
    ],
    blendTrees: [],
  };
}

function makeInputs(machine: StateMachine): InputValues {
  return {
    values: new Float32Array(machine.inputs.length),
    triggers: new Uint8Array(machine.inputs.length),
  };
}

describe('evaluateCondition', () => {
  const machine = makeMachine();
  const map = inputIndexMap(machine);

  it('truth table for numeric ops', () => {
    const inputs = makeInputs(machine);
    inputs.values[1] = 5; // speed = 5

    expect(evaluateCondition({ inputId: 'i_speed', op: 'eq', value: 5 }, inputs, map)).toBe(true);
    expect(evaluateCondition({ inputId: 'i_speed', op: 'eq', value: 6 }, inputs, map)).toBe(false);
    expect(evaluateCondition({ inputId: 'i_speed', op: 'neq', value: 5 }, inputs, map)).toBe(false);
    expect(evaluateCondition({ inputId: 'i_speed', op: 'neq', value: 6 }, inputs, map)).toBe(true);
    expect(evaluateCondition({ inputId: 'i_speed', op: 'gt', value: 4 }, inputs, map)).toBe(true);
    expect(evaluateCondition({ inputId: 'i_speed', op: 'gt', value: 5 }, inputs, map)).toBe(false);
    expect(evaluateCondition({ inputId: 'i_speed', op: 'gte', value: 5 }, inputs, map)).toBe(true);
    expect(evaluateCondition({ inputId: 'i_speed', op: 'lt', value: 6 }, inputs, map)).toBe(true);
    expect(evaluateCondition({ inputId: 'i_speed', op: 'lt', value: 5 }, inputs, map)).toBe(false);
    expect(evaluateCondition({ inputId: 'i_speed', op: 'lte', value: 5 }, inputs, map)).toBe(true);
  });

  it('boolean true/false operators', () => {
    const inputs = makeInputs(machine);
    inputs.values[0] = 0;
    expect(evaluateCondition({ inputId: 'i_walk', op: 'true' }, inputs, map)).toBe(false);
    expect(evaluateCondition({ inputId: 'i_walk', op: 'false' }, inputs, map)).toBe(true);
    inputs.values[0] = 1;
    expect(evaluateCondition({ inputId: 'i_walk', op: 'true' }, inputs, map)).toBe(true);
    expect(evaluateCondition({ inputId: 'i_walk', op: 'false' }, inputs, map)).toBe(false);
  });

  it('fired requires the trigger flag', () => {
    const inputs = makeInputs(machine);
    expect(evaluateCondition({ inputId: 'i_jump', op: 'fired' }, inputs, map)).toBe(false);
    inputs.triggers[2] = 1;
    expect(evaluateCondition({ inputId: 'i_jump', op: 'fired' }, inputs, map)).toBe(true);
  });

  it('unknown inputs evaluate to false', () => {
    const inputs = makeInputs(machine);
    expect(evaluateCondition({ inputId: 'nope', op: 'true' }, inputs, map)).toBe(false);
    expect(evaluateCondition({ inputId: 'nope', op: 'eq', value: 0 }, inputs, map)).toBe(false);
  });
});

describe('evaluateGroup', () => {
  const machine = makeMachine();
  const map = inputIndexMap(machine);

  it('empty AND is true, empty OR is false', () => {
    const inputs = makeInputs(machine);
    expect(evaluateGroup({ kind: 'and', conditions: [] }, inputs, map)).toBe(true);
    expect(evaluateGroup({ kind: 'or', conditions: [] }, inputs, map)).toBe(false);
  });

  it('AND short-circuits to false on first failing leaf', () => {
    const inputs = makeInputs(machine);
    inputs.values[1] = 5;
    const group: ConditionGroup = {
      kind: 'and',
      conditions: [
        { inputId: 'i_speed', op: 'gt', value: 0 }, // true
        { inputId: 'i_speed', op: 'eq', value: 99 }, // false
      ],
    };
    expect(evaluateGroup(group, inputs, map)).toBe(false);
  });

  it('OR short-circuits to true on first passing leaf', () => {
    const inputs = makeInputs(machine);
    inputs.values[1] = 5;
    const group: ConditionGroup = {
      kind: 'or',
      conditions: [
        { inputId: 'i_speed', op: 'eq', value: 99 }, // false
        { inputId: 'i_speed', op: 'gt', value: 0 }, // true
      ],
    };
    expect(evaluateGroup(group, inputs, map)).toBe(true);
  });

  it('nested groups recurse', () => {
    const inputs = makeInputs(machine);
    inputs.values[0] = 1; // isWalking
    inputs.values[1] = 3; // speed
    const group: ConditionGroup = {
      kind: 'and',
      conditions: [
        { inputId: 'i_walk', op: 'true' },
        {
          kind: 'or',
          conditions: [
            { inputId: 'i_speed', op: 'eq', value: 99 },
            { inputId: 'i_speed', op: 'gt', value: 1 },
          ],
        },
      ],
    };
    expect(evaluateGroup(group, inputs, map)).toBe(true);
  });
});
