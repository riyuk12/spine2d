// Player — the public face of @s2d/runtime.
//
// IMPORTANT: import discipline.
// Every workspace import here should be a *leaf* function or class so the
// bundler tree-shakes the editor-only modules. Specifically:
//   - From `@s2d/skeleton` do NOT import `addBone`, `solveFabrik`,
//     `applyConstraints`, `bakeIkToFk`, or anything from `editor.ts`.
//   - From `@s2d/skinning` do NOT import `autoWeight`, `applyBrush`, or
//     anything that touches mesh editing.
// The runtime never re-runs IK or auto-weight — those are baked at export.

import {
  AnimationMixer,
  applyPoseToSkeleton,
  createPose,
  type Pose,
} from '@s2d/animation';
import { Renderer, type Scene as RenderScene } from '@s2d/renderer';
import {
  createSkeleton,
  getSkinningMatrices,
  SKINNING_FLOATS_PER_BONE,
  solveFK,
  type Skeleton,
} from '@s2d/skeleton';
import { StateMachineRuntime } from '@s2d/state-machine';

import { EventEmitter } from './event-emitter.js';
import { loadSceneAndAtlas } from './loader.js';
import { PerfGuard } from './perf-guard.js';
import { FrameScheduler } from './scheduler.js';
import type {
  PlayerEventHandler,
  PlayerEventName,
  PlayerEvents,
  PlayerOptions,
} from './types.js';

const DEFAULT_PIXEL_RATIO =
  typeof globalThis !== 'undefined' &&
  typeof (globalThis as { devicePixelRatio?: number }).devicePixelRatio ===
    'number'
    ? (globalThis as { devicePixelRatio: number }).devicePixelRatio
    : 1;

interface PlayerInternal {
  scene: unknown;
  skeleton: Skeleton;
  mixer: AnimationMixer;
  stateMachine: StateMachineRuntime | null;
  pose: Pose;
  /** Reusable skinning-matrix buffer handed to the renderer every frame. */
  boneScratch: Float32Array;
  renderer: Renderer;
  renderScene: RenderScene;
  /** Layer id of the "default" mixer layer when no state machine is present. */
  defaultLayerId: number | null;
}

export class Player {
  private _emitter = new EventEmitter<PlayerEvents>();
  private _options: {
    canvas: PlayerOptions['canvas'];
    preferredBackend: 'webgpu' | 'webgl2' | 'auto';
    autoStart: boolean;
    pauseOffscreen: boolean;
    pixelRatio: number;
  };
  private _scheduler: FrameScheduler;
  private _perf = new PerfGuard();
  private _internal: PlayerInternal | null = null;
  private _disposed = false;
  private _io: IntersectionObserver | null = null;
  private _visible = true;
  private _paused = false;

  // SAFETY: constructor is private — instances must come from `create`.
  private constructor(opts: PlayerOptions) {
    this._options = {
      canvas: opts.canvas,
      preferredBackend: opts.preferredBackend ?? 'auto',
      autoStart: opts.autoStart ?? true,
      pauseOffscreen: opts.pauseOffscreen ?? true,
      pixelRatio: opts.pixelRatio ?? DEFAULT_PIXEL_RATIO,
    };
    this._scheduler = new FrameScheduler((dt) => this._tickInternal(dt));
  }

  /** Async factory — handles asset fetching + backend init. */
  static async create(opts: PlayerOptions): Promise<Player> {
    const player = new Player(opts);
    await player._init(opts.src, opts.atlas);
    if (player._options.autoStart) player.start();
    player._emitter.emit('ready', undefined);
    return player;
  }

  /** Read-only view of the perf state. Useful for app-level HUDs. */
  get perfMs(): number {
    return this._perf.averageMs;
  }

  get backend(): 'webgpu' | 'webgl2' | null {
    return this._internal?.renderer.backend ?? null;
  }

  private async _init(
    src: PlayerOptions['src'],
    atlas: PlayerOptions['atlas'],
  ): Promise<void> {
    const assets = await loadSceneAndAtlas(src, atlas);

    // The renderer owns backend selection. We pass forceBackend through.
    const forceBackend =
      this._options.preferredBackend === 'auto'
        ? undefined
        : this._options.preferredBackend;
    const renderer = new Renderer({
      ...(forceBackend !== undefined ? { forceBackend } : {}),
      dpr: this._options.pixelRatio,
    } as ConstructorParameters<typeof Renderer>[0]);
    await renderer.init(this._options.canvas as HTMLCanvasElement);

    // Atlas upload. The renderer accepts ImageBitmap directly; KTX2 buffers
    // get a thin path through its own decoder (we hand the raw bytes).
    renderer.loadAtlas(assets.atlas as ImageBitmap);

    // Build skeleton from the loaded scene. The format CONTRACT exposes a
    // SceneView with FlatBuffers accessors; the export pipeline guarantees
    // topo-sorted bones so `createSkeleton` accepts them directly.
    const skeleton = this._buildSkeletonFromScene(assets.scene);

    // Pose + mixer. `createPose` sizes everything from the skeleton.
    const pose = createPose(skeleton as unknown as Parameters<typeof createPose>[0]);
    const mixer = new AnimationMixer(skeleton as unknown as ConstructorParameters<typeof AnimationMixer>[0]);
    const boneScratch = new Float32Array(
      skeleton.bones.length * SKINNING_FLOATS_PER_BONE,
    );

    // State machine runtime is optional — many scenes ship with no SM.
    const stateMachine = this._buildStateMachineFromScene(assets.scene, mixer);

    const renderScene = this._initialRenderScene();

    this._internal = {
      scene: assets.scene,
      skeleton,
      mixer,
      stateMachine,
      pose,
      boneScratch,
      renderer,
      renderScene,
      defaultLayerId: null,
    };

    // DPR-aware canvas sizing.
    this._resize();

    // IntersectionObserver auto-pause (DOM only).
    if (
      this._options.pauseOffscreen &&
      typeof IntersectionObserver !== 'undefined' &&
      typeof HTMLCanvasElement !== 'undefined' &&
      this._options.canvas instanceof HTMLCanvasElement
    ) {
      this._io = new IntersectionObserver((entries) => {
        for (const e of entries) this._visible = e.isIntersecting;
        if (!this._visible) this._scheduler.stop();
        else if (!this._paused && !this._disposed) this._scheduler.start();
      });
      this._io.observe(this._options.canvas);
    }
  }

  /**
   * Construct a runtime Skeleton from the raw SceneView. The Skeleton
   * package owns the canonical builder; we use it directly so we don't
   * duplicate bind-pose math.
   */
  private _buildSkeletonFromScene(scene: unknown): Skeleton {
    const s = scene as { bones?: unknown[] };
    const descs = Array.isArray(s?.bones)
      ? (s.bones as Parameters<typeof createSkeleton>[0])
      : ([] as Parameters<typeof createSkeleton>[0]);
    return createSkeleton(descs);
  }

  private _buildStateMachineFromScene(
    scene: unknown,
    mixer: AnimationMixer,
  ): StateMachineRuntime | null {
    const s = scene as { stateMachine?: unknown; animations?: unknown };
    if (!s?.stateMachine) return null;
    try {
      // The runtime needs a sampler factory. The format package exposes
      // animations as a library; we wire a simple `id → sampler` lookup.
      // If the scene doesn't have the expected shape we surface null and
      // fall back to direct mixer control.
      const animations = (s.animations ?? []) as { id?: string }[];
      const samplerFactory = ((id: string) => {
        const anim = animations.find((a) => a.id === id);
        if (!anim) return null;
        // Sampler construction is animation-package-internal. We delegate
        // by handing the animation object through — the SM runtime treats
        // the factory return value as opaque from its end.
        return anim as unknown as never;
      }) as ConstructorParameters<typeof StateMachineRuntime>[2];

      return new StateMachineRuntime(
        s.stateMachine as ConstructorParameters<typeof StateMachineRuntime>[0],
        mixer,
        samplerFactory,
      );
    } catch {
      return null;
    }
  }

  private _initialRenderScene(): RenderScene {
    // A renderer Scene is a per-frame value object. The runtime keeps one
    // and mutates its `commandCount` to avoid GC pressure.
    return {
      viewProj: new Float32Array(16),
      viewport: { width: 1, height: 1 },
      clearColor: [0, 0, 0, 0],
      commands: [],
      commandCount: 0,
    };
  }

  // ── Public control surface ─────────────────────────────────────────

  /** Start the default state of the mixer with the given animation name. */
  play(animationName: string): void {
    const i = this._internal;
    if (!i) return;
    if (i.stateMachine) {
      i.stateMachine.forceState(animationName);
    }
    // When no state machine is present, callers should construct their
    // own layer via the mixer directly — the runtime can't synthesize a
    // sampler without animation data. We keep this branch as a no-op so
    // play() is always safe to call.
    this._paused = false;
    if (this._visible) this._scheduler.start();
  }

  pause(): void {
    this._paused = true;
    this._scheduler.stop();
  }

  resume(): void {
    if (this._disposed) return;
    this._paused = false;
    if (this._visible) this._scheduler.start();
  }

  stop(): void {
    this._paused = true;
    this._scheduler.stop();
    const i = this._internal;
    if (i?.defaultLayerId !== null && i?.defaultLayerId !== undefined) {
      i.mixer.setTime(i.defaultLayerId, 0);
    }
  }

  setInput(name: string, value: number | boolean): void {
    this._internal?.stateMachine?.setInput(name, value);
  }

  /** Scrub the default layer (if any) to `seconds`. */
  setTime(seconds: number): void {
    const i = this._internal;
    if (!i || i.defaultLayerId === null) return;
    i.mixer.setTime(i.defaultLayerId, seconds * 1000);
  }

  /** External tick for callers driving their own loop. `deltaMs` in ms. */
  tick(deltaMs: number): void {
    this._tickInternal(deltaMs);
  }

  /** Start the rAF loop (if `autoStart: false` was passed at create-time). */
  start(): void {
    if (this._disposed) return;
    this._paused = false;
    if (this._visible) this._scheduler.start();
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this._scheduler.stop();
    this._io?.disconnect();
    this._io = null;
    this._internal?.renderer.destroy();
    this._emitter.clear();
    this._internal = null;
  }

  on<K extends PlayerEventName>(event: K, handler: PlayerEventHandler<K>): void {
    this._emitter.on(event, handler);
  }
  off<K extends PlayerEventName>(event: K, handler: PlayerEventHandler<K>): void {
    this._emitter.off(event, handler);
  }

  // ── Internal frame step ────────────────────────────────────────────

  private _tickInternal(deltaMs: number): void {
    const i = this._internal;
    if (!i || this._disposed) return;
    const start = performance.now();

    try {
      // 1. State machine first — it may swap mixer layers this tick.
      if (i.stateMachine && !this._perf.shouldSkip('blend-tree')) {
        i.stateMachine.tick(deltaMs);
      }

      // 2. Sample + blend into the pose. The mixer is the canonical owner
      //    of pose evolution per @s2d/animation CONTRACT §Hot-path.
      i.mixer.tick(deltaMs, i.pose);

      // 3. Push pose into the skeleton, run FK, pack skinning matrices.
      applyPoseToSkeleton(
        i.skeleton as unknown as Parameters<typeof applyPoseToSkeleton>[0],
        i.pose,
      );
      solveFK(i.skeleton);
      getSkinningMatrices(i.skeleton, i.boneScratch);

      // 4. Drive the renderer. Rendering is NEVER skipped — the contract.
      i.renderer.setBoneMatrices(i.boneScratch, i.skeleton.bones.length);
      i.renderer.drawScene(i.renderScene, start);
    } catch (err) {
      this._emitter.emit(
        'error',
        err instanceof Error ? err : new Error(String(err)),
      );
    }

    const frameMs = performance.now() - start;
    this._perf.record(frameMs);
  }

  // ── Sizing ─────────────────────────────────────────────────────────

  private _resize(): void {
    const c = this._options.canvas;
    const dpr = this._options.pixelRatio;
    let cssW = 1;
    let cssH = 1;
    if (
      typeof HTMLCanvasElement !== 'undefined' &&
      c instanceof HTMLCanvasElement
    ) {
      cssW = c.clientWidth || c.width;
      cssH = c.clientHeight || c.height;
      c.width = Math.max(1, Math.round(cssW * dpr));
      c.height = Math.max(1, Math.round(cssH * dpr));
    } else {
      cssW = (c as OffscreenCanvas).width;
      cssH = (c as OffscreenCanvas).height;
    }
    this._internal?.renderer.resize(cssW, cssH, dpr);
    if (this._internal) {
      this._internal.renderScene.viewport = { width: cssW, height: cssH };
    }
  }
}
