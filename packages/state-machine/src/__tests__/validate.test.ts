import { describe, expect, it } from 'vitest';

import { validateMachine } from '../validate.js';
import { InputType, type StateMachine } from '../types.js';

function base(): StateMachine {
  return {
    id: 'm',
    defaultStateId: 'idle',
    inputs: [{ id: 'i_speed', name: 'speed', type: InputType.Number, defaultValue: 0 }],
    states: [
      { id: 'idle', name: 'Idle', animationId: 'idle_anim', loop: true, speed: 1 },
      { id: 'walk', name: 'Walk', animationId: 'walk_anim', loop: true, speed: 1 },
    ],
    transitions: [
      {
        id: 't1',
        from: 'idle',
        to: 'walk',
        duration: 200,
        condition: {
          kind: 'and',
          conditions: [{ inputId: 'i_speed', op: 'gt', value: 0 }],
        },
        interruptible: true,
        priority: 0,
      },
    ],
    blendTrees: [],
  };
}

describe('validateMachine', () => {
  const library = new Set(['idle_anim', 'walk_anim']);

  it('clean machine produces no errors', () => {
    const issues = validateMachine(base(), library);
    expect(issues.filter((i) => i.severity === 'error')).toHaveLength(0);
  });

  it('flags missing default state', () => {
    const m = base();
    m.defaultStateId = 'ghost';
    const issues = validateMachine(m, library);
    expect(issues.some((i) => i.code === 'missing-default-state')).toBe(true);
  });

  it('flags missing transition target', () => {
    const m = base();
    m.transitions[0]!.to = 'ghost';
    const issues = validateMachine(m, library);
    expect(issues.some((i) => i.code === 'transition-to-missing')).toBe(true);
  });

  it('flags missing animation refs', () => {
    const m = base();
    m.states[0]!.animationId = 'missing_anim';
    const issues = validateMachine(m, library);
    expect(issues.some((i) => i.code === 'state-animation-missing')).toBe(true);
  });

  it('flags unreachable states as warnings', () => {
    const m = base();
    m.transitions = []; // walk is now unreachable from idle
    const issues = validateMachine(m, library);
    expect(
      issues.some((i) => i.code === 'state-unreachable' && i.entityId === 'walk'),
    ).toBe(true);
  });

  it('flags condition input typos', () => {
    const m = base();
    m.transitions[0]!.condition = {
      kind: 'and',
      conditions: [{ inputId: 'i_typo', op: 'true' }],
    };
    const issues = validateMachine(m, library);
    expect(issues.some((i) => i.code === 'condition-input-missing')).toBe(true);
  });

  it('flags duplicate state ids', () => {
    const m = base();
    m.states.push({
      id: 'idle',
      name: 'Idle 2',
      animationId: 'idle_anim',
      loop: true,
      speed: 1,
    });
    const issues = validateMachine(m, library);
    expect(issues.some((i) => i.code === 'duplicate-state')).toBe(true);
  });

  it('flags blend tree referencing missing animation', () => {
    const m = base();
    m.blendTrees.push({
      id: 'bt1',
      kind: '1d',
      inputId: 'i_speed',
      nodes: [{ value: 0, animationId: 'nope' }],
    });
    const issues = validateMachine(m, library);
    expect(
      issues.some((i) => i.code === 'blend-tree-node-animation-missing'),
    ).toBe(true);
  });
});
