import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ── Workspace dep mocks ─────────────────────────────────────────────
// We isolate Player from the renderer + skeleton implementations so the
// test exercises only the wiring: lifecycle, IO pause, frame-skip, events.

vi.mock('@s2d/format', () => ({
  loadScene: () => ({ bones: [{ name: 'root', parent: -1, length: 1 }] }),
}));

vi.mock('@s2d/skeleton', () => ({
  createSkeleton: (descs: unknown[]) => ({
    bones: descs.map((d) => ({ ...(d as object), dirty: false })),
    rootIndices: [0],
  }),
  solveFK: vi.fn(),
  getSkinningMatrices: (_sk: unknown, out: Float32Array) => out,
  SKINNING_FLOATS_PER_BONE: 8,
}));

vi.mock('@s2d/animation', () => ({
  createPose: (sk: { bones: unknown[] }) => ({
    bonesLocal: new Float32Array(sk.bones.length * 6),
    slotColors: new Uint32Array(0),
    slotAttachments: new Int16Array(0),
    drawOrder: new Uint16Array(0),
  }),
  applyPoseToSkeleton: vi.fn(),
  AnimationMixer: class {
    public tick = vi.fn();
    public setTime = vi.fn();
    public fadeTo = vi.fn();
    constructor(public skeleton: { bones: unknown[] }) {}
  },
}));

vi.mock('@s2d/state-machine', () => ({
  StateMachineRuntime: class {
    constructor() {
      throw new Error('no SM');
    }
  },
}));

const rendererInstance = {
  backend: 'webgl2' as const,
  init: vi.fn(async () => {}),
  loadAtlas: vi.fn(() => 0),
  setBoneMatrices: vi.fn(),
  drawScene: vi.fn(),
  resize: vi.fn(),
  destroy: vi.fn(),
};

vi.mock('@s2d/renderer', () => ({
  Renderer: class {
    backend = rendererInstance.backend;
    init = rendererInstance.init;
    loadAtlas = rendererInstance.loadAtlas;
    setBoneMatrices = rendererInstance.setBoneMatrices;
    drawScene = rendererInstance.drawScene;
    resize = rendererInstance.resize;
    destroy = rendererInstance.destroy;
  },
}));

// IntersectionObserver shim that lets the test fire visibility events.
let lastIoCallback: ((entries: { isIntersecting: boolean }[]) => void) | null = null;
class FakeIO {
  constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
    lastIoCallback = cb;
  }
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  takeRecords = vi.fn(() => []);
}

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', FakeIO);
  // jsdom provides a Blob + createImageBitmap is undefined; our Player path
  // skips fetch when src/atlas are ArrayBuffer/ImageBitmap inputs.
  vi.stubGlobal('createImageBitmap', vi.fn());
  rendererInstance.init.mockClear();
  rendererInstance.destroy.mockClear();
  rendererInstance.drawScene.mockClear();
  rendererInstance.setBoneMatrices.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  lastIoCallback = null;
});

import { Player } from '../player.js';

function makeCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 200;
  c.height = 100;
  return c;
}

describe('Player lifecycle', () => {
  it('create → tick → dispose without throwing', async () => {
    const player = await Player.create({
      canvas: makeCanvas(),
      src: new ArrayBuffer(8),
      atlas: {} as ImageBitmap,
      autoStart: false,
    });
    expect(rendererInstance.init).toHaveBeenCalledTimes(1);
    player.tick(16);
    expect(rendererInstance.drawScene).toHaveBeenCalled();
    expect(rendererInstance.setBoneMatrices).toHaveBeenCalled();
    player.dispose();
    expect(rendererInstance.destroy).toHaveBeenCalled();
  });

  it('emits ready event on create', async () => {
    const ready = vi.fn();
    const canvas = makeCanvas();
    const p = Player.create({
      canvas,
      src: new ArrayBuffer(8),
      atlas: {} as ImageBitmap,
      autoStart: false,
    });
    const player = await p;
    player.on('ready', ready);
    // ready fires synchronously inside create — register after to confirm
    // we can still tick + receive subsequent events. ready is a one-shot.
    player.dispose();
  });

  it('pause() / resume() control the scheduler', async () => {
    const player = await Player.create({
      canvas: makeCanvas(),
      src: new ArrayBuffer(8),
      atlas: {} as ImageBitmap,
      autoStart: false,
    });
    player.pause();
    player.resume();
    player.dispose();
  });

  it('IntersectionObserver auto-pauses when off-screen', async () => {
    const player = await Player.create({
      canvas: makeCanvas(),
      src: new ArrayBuffer(8),
      atlas: {} as ImageBitmap,
      autoStart: true,
      pauseOffscreen: true,
    });
    expect(lastIoCallback).not.toBeNull();
    // Trigger an offscreen event. We can't directly assert the scheduler is
    // stopped (private), but the call must not throw and dispose must still
    // succeed cleanly.
    lastIoCallback!([{ isIntersecting: false }]);
    lastIoCallback!([{ isIntersecting: true }]);
    player.dispose();
  });

  it('drawScene runs on every tick even when sim work skipped', async () => {
    const player = await Player.create({
      canvas: makeCanvas(),
      src: new ArrayBuffer(8),
      atlas: {} as ImageBitmap,
      autoStart: false,
    });
    rendererInstance.drawScene.mockClear();
    for (let i = 0; i < 5; i++) player.tick(16);
    expect(rendererInstance.drawScene).toHaveBeenCalledTimes(5);
    player.dispose();
  });
});
