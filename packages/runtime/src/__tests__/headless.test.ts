import { describe, expect, it, vi } from 'vitest';

// Mock the workspace deps so we don't need a real .s2d buffer. The behavioural
// contract of `createHeadlessRuntime` is that it wires scene → skeleton →
// mixer → state-machine in that order, ticks deterministically, and surfaces
// pose/skeleton/metrics. Each dep already has its own unit tests; we only
// verify the wiring + determinism here.

vi.mock('@s2d/format', () => ({
  loadScene: (buf: ArrayBuffer) => ({
    // Synthesise a 2-bone scene with no SM.
    bones: [
      { name: 'root', parent: -1, length: 10 },
      { name: 'child', parent: 0, length: 10 },
    ],
    animations: [],
    _buf: buf,
  }),
}));

vi.mock('@s2d/skeleton', async () => {
  return {
    createSkeleton: (descs: { name: string; parent: number }[]) => ({
      bones: descs.map((d) => ({ ...d, dirty: false })),
      rootIndices: descs.map((_, i) => i).filter((i) => descs[i]!.parent < 0),
    }),
    solveFK: () => {},
    getSkinningMatrices: (sk: { bones: unknown[] }, out: Float32Array) => {
      for (let i = 0; i < out.length; i++) out[i] = i;
      return out;
    },
    SKINNING_FLOATS_PER_BONE: 8,
  };
});

vi.mock('@s2d/animation', () => ({
  createPose: (sk: { bones: unknown[] }) => ({
    bonesLocal: new Float32Array(sk.bones.length * 6),
    slotColors: new Uint32Array(0),
    slotAttachments: new Int16Array(0),
    drawOrder: new Uint16Array(0),
  }),
  applyPoseToSkeleton: () => {},
  AnimationMixer: class {
    tick = vi.fn();
    setTime = vi.fn();
    fadeTo = vi.fn();
    constructor(public skeleton: { bones: unknown[] }) {}
  },
}));

vi.mock('@s2d/state-machine', () => ({
  StateMachineRuntime: class {
    constructor() {
      throw new Error('no SM in test scene');
    }
  },
}));

import { createHeadlessRuntime } from '../headless.js';

describe('createHeadlessRuntime', () => {
  it('ticks deterministically and accumulates time', () => {
    const rt = createHeadlessRuntime({ src: new ArrayBuffer(8) });
    rt.tick(16);
    rt.tick(16);
    rt.tick(16);
    const m = rt.metrics();
    expect(m.ticks).toBe(3);
    expect(m.elapsedMs).toBe(48);
    expect(m.boneCount).toBe(2);
    expect(m.lastBones.length).toBe(16);
  });

  it('exposes pose and skeleton handles', () => {
    const rt = createHeadlessRuntime({ src: new ArrayBuffer(8) });
    expect(rt.pose().bonesLocal.length).toBe(12);
    expect(rt.skeleton().bones.length).toBe(2);
  });

  it('dispose() halts further ticks', () => {
    const rt = createHeadlessRuntime({ src: new ArrayBuffer(8) });
    rt.tick(10);
    rt.dispose();
    rt.tick(10);
    expect(rt.metrics().ticks).toBe(1);
  });

  it('two runtimes given same inputs reach identical state', () => {
    const a = createHeadlessRuntime({ src: new ArrayBuffer(8) });
    const b = createHeadlessRuntime({ src: new ArrayBuffer(8) });
    for (let i = 0; i < 5; i++) {
      a.tick(16);
      b.tick(16);
    }
    expect(a.metrics().elapsedMs).toBe(b.metrics().elapsedMs);
    expect(Array.from(a.metrics().lastBones)).toEqual(
      Array.from(b.metrics().lastBones),
    );
  });
});
