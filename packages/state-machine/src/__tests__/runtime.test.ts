import { describe, expect, it } from 'vitest';

import { StateMachineRuntime } from '../runtime.js';
import { InputType, type StateMachine } from '../types.js';
import { MockMixer, MockSampler, asMixer, asSampler } from './mock-mixer.js';

function basicMachine(): StateMachine {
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
      { id: 'jump', name: 'Jump', animationId: 'jump_anim', loop: false, speed: 1 },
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
      {
        id: 't2',
        from: 'walk',
        to: 'idle',
        duration: 200,
        condition: {
          kind: 'and',
          conditions: [{ inputId: 'i_speed', op: 'lte', value: 0 }],
        },
        interruptible: true,
        priority: 0,
      },
      {
        id: 't_jump_from_idle',
        from: 'idle',
        to: 'jump',
        duration: 0,
        condition: {
          kind: 'and',
          conditions: [{ inputId: 'i_jump', op: 'fired' }],
        },
        interruptible: false,
        priority: 10,
      },
    ],
    blendTrees: [],
  };
}

function setupRuntime(): {
  rt: StateMachineRuntime;
  mixer: MockMixer;
} {
  const machine = basicMachine();
  const mixer = new MockMixer();
  const rt = new StateMachineRuntime(machine, asMixer(mixer), (id) =>
    asSampler(new MockSampler(id)),
  );
  return { rt, mixer };
}

describe('StateMachineRuntime — startup', () => {
  it('enters the default state with a layer at full weight', () => {
    const { rt, mixer } = setupRuntime();
    expect(rt.currentStateId).toBe('idle');
    expect(mixer.layers).toHaveLength(1);
    expect(mixer.layers[0]?.weight).toBe(1);
    expect((mixer.layers[0]?.sampler as MockSampler).animationId).toBe('idle_anim');
  });

  it('forceState swaps the layer without crossfading', () => {
    const { rt, mixer } = setupRuntime();
    rt.forceState('walk');
    expect(rt.currentStateId).toBe('walk');
    expect(mixer.layers).toHaveLength(1);
    expect((mixer.layers[0]?.sampler as MockSampler).animationId).toBe('walk_anim');
    expect(rt.inCrossfade).toBe(false);
  });
});

describe('StateMachineRuntime — transitions', () => {
  it('changing input fires a transition and starts a crossfade', () => {
    const { rt, mixer } = setupRuntime();
    rt.setInput('speed', 1);
    rt.tick(16);
    expect(rt.currentStateId).toBe('walk');
    expect(rt.inCrossfade).toBe(true);
    expect(mixer.layers).toHaveLength(2);
    // Outgoing layer (idle) is fading to 0, incoming (walk) to 1.
    const idle = mixer.layers.find(
      (l) => (l.sampler as MockSampler).animationId === 'idle_anim',
    );
    const walk = mixer.layers.find(
      (l) => (l.sampler as MockSampler).animationId === 'walk_anim',
    );
    expect(idle?.targetWeight).toBe(0);
    expect(walk?.targetWeight).toBe(1);
  });

  it('crossfade math: t=0 has weight A=1, B=0; t=duration has A=0, B=1', () => {
    const { rt, mixer } = setupRuntime();
    rt.setInput('speed', 1);
    rt.tick(0); // fires transition; clocks still at start
    const idleLayer = mixer.layers.find(
      (l) => (l.sampler as MockSampler).animationId === 'idle_anim',
    )!;
    const walkLayer = mixer.layers.find(
      (l) => (l.sampler as MockSampler).animationId === 'walk_anim',
    )!;
    expect(idleLayer.weight).toBeCloseTo(1, 5);
    expect(walkLayer.weight).toBeCloseTo(0, 5);

    // Advance halfway through the 200ms fade.
    mixer.advance(100);
    expect(idleLayer.weight).toBeCloseTo(0.5, 5);
    expect(walkLayer.weight).toBeCloseTo(0.5, 5);

    // Finish the fade — runtime should complete and drop the old layer.
    mixer.advance(100);
    rt.tick(200);
    expect(rt.inCrossfade).toBe(false);
    expect(mixer.layers).toHaveLength(1);
    expect((mixer.layers[0]?.sampler as MockSampler).animationId).toBe('walk_anim');
    expect(mixer.layers[0]?.weight).toBeCloseTo(1, 5);
  });

  it('higher-priority transition wins on the same tick', () => {
    const { rt, mixer } = setupRuntime();
    // Both speed-based (priority 0) and jump-fired (priority 10) are eligible.
    rt.setInput('speed', 1);
    rt.setInput('jump', true);
    rt.tick(16);
    // Jump should win because its priority is higher and duration is 0
    // (instantaneous).
    expect(rt.currentStateId).toBe('jump');
    expect(mixer.layers).toHaveLength(1);
    expect((mixer.layers[0]?.sampler as MockSampler).animationId).toBe('jump_anim');
  });
});

describe('StateMachineRuntime — triggers', () => {
  it('a trigger that does not fire any transition is auto-consumed after one tick', () => {
    const { rt } = setupRuntime();
    // Only jump-from-idle exists; force into walk so that no transition is
    // listening for `jump`. Keep `speed > 0` so walk→idle stays inactive.
    rt.setInput('speed', 1);
    rt.forceState('walk');
    rt.setInput('jump', true);
    // After this tick the trigger should have been auto-cleared.
    rt.tick(16);
    expect(rt.inputs.triggers[1]).toBe(0);
    // Subsequent ticks should not re-fire anything.
    rt.tick(16);
    expect(rt.currentStateId).toBe('walk');
  });

  it('a trigger consumed by a fired transition is cleared', () => {
    const { rt } = setupRuntime();
    rt.setInput('jump', true);
    rt.tick(16);
    expect(rt.currentStateId).toBe('jump');
    expect(rt.inputs.triggers[1]).toBe(0);
  });
});

describe('StateMachineRuntime — blend trees', () => {
  it('blend-tree state spawns one layer per active animation', () => {
    const machine: StateMachine = {
      id: 'bt',
      defaultStateId: 'loco',
      inputs: [{ id: 'speed', name: 'speed', type: InputType.Number, defaultValue: 0.5 }],
      states: [
        {
          id: 'loco',
          name: 'Locomotion',
          animationId: null,
          blendTreeId: 'bt1',
          loop: true,
          speed: 1,
        },
      ],
      transitions: [],
      blendTrees: [
        {
          id: 'bt1',
          kind: '1d',
          inputId: 'speed',
          nodes: [
            { value: 0, animationId: 'idle' },
            { value: 1, animationId: 'walk' },
          ],
        },
      ],
    };
    const mixer = new MockMixer();
    new StateMachineRuntime(machine, asMixer(mixer), (id) => asSampler(new MockSampler(id)));
    // 50% between idle/walk → two layers, each at 0.5.
    expect(mixer.layers).toHaveLength(2);
    const weights = mixer.layers.map((l) => l.weight).sort();
    expect(weights[0]).toBeCloseTo(0.5, 5);
    expect(weights[1]).toBeCloseTo(0.5, 5);
  });
});
