import { describe, expect, it } from 'vitest';

import { fromBinary, fromDocument, toBinary, toDocument } from '../serialize.js';
import { InputType, type StateMachine } from '../types.js';

function sample(): StateMachine {
  return {
    id: 'm',
    defaultStateId: 'idle',
    inputs: [
      { id: 'i_speed', name: 'speed', type: InputType.Number, defaultValue: 0 },
      { id: 'i_jump', name: 'jump', type: InputType.Trigger, defaultValue: 0 },
    ],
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
          conditions: [{ inputId: 'i_speed', op: 'gt', value: 0.1 }],
        },
        interruptible: true,
        priority: 0,
      },
    ],
    blendTrees: [],
  };
}

describe('serialize document form', () => {
  it('toDocument/fromDocument round-trip preserves shape', () => {
    const m = sample();
    const json = toDocument(m);
    const back = fromDocument(JSON.parse(JSON.stringify(json)));
    expect(back).toEqual(m);
  });

  it('fromDocument throws on missing required fields', () => {
    expect(() => fromDocument({})).toThrow();
    expect(() => fromDocument({ id: 'x' })).toThrow();
  });
});

describe('serialize binary form', () => {
  it('round-trips through index encoding', () => {
    const m = sample();
    const animations = ['idle_anim', 'walk_anim'];
    const bin = toBinary(m, animations);
    const back = fromBinary(bin, animations);
    expect(back.defaultStateId).toBe(m.defaultStateId);
    expect(back.states).toEqual(m.states);
    expect(back.transitions[0]?.condition).toEqual(m.transitions[0]?.condition);
  });

  it('blend tree round-trip 1D + 2D', () => {
    const m: StateMachine = {
      id: 'm',
      defaultStateId: 's',
      inputs: [
        { id: 'x', name: 'x', type: InputType.Number, defaultValue: 0 },
        { id: 'y', name: 'y', type: InputType.Number, defaultValue: 0 },
      ],
      states: [{ id: 's', name: 's', animationId: 'a', loop: true, speed: 1 }],
      transitions: [],
      blendTrees: [
        {
          id: 'bt1',
          kind: '1d',
          inputId: 'x',
          nodes: [
            { value: 0, animationId: 'a' },
            { value: 1, animationId: 'b' },
          ],
        },
        {
          id: 'bt2',
          kind: '2d',
          inputIdX: 'x',
          inputIdY: 'y',
          nodes: [
            { x: 0, y: 0, animationId: 'a' },
            { x: 1, y: 0, animationId: 'b' },
            { x: 0, y: 1, animationId: 'c' },
          ],
        },
      ],
    };
    const animations = ['a', 'b', 'c'];
    const bin = toBinary(m, animations);
    const back = fromBinary(bin, animations);
    expect(back.blendTrees).toEqual(m.blendTrees);
  });
});
