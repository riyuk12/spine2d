# `@s2d/runtime` — Contract

Module 15 of the spine2d plan (PLAN §15). This is the shippable,
embed-anywhere player. Anything not listed here is internal and may
change without a changeset note.

## Size budget

| Build | Target gz | Includes |
|---|---|---|
| `@s2d/runtime` (default) | **< 20 KB** | WebGPU + WebGL2 backends |
| `@s2d/runtime/webgl2-only` | **< 12 KB** | WebGL2-only fallback |
| Combined | **< 30 KB** | per PLAN §15 |

The combined cap is the hard ceiling for the package. The `webgl2-only`
entry is meant for environments with no WebGPU and produces a strictly
smaller bundle by tree-shaking the WebGPU backend code from
`@s2d/renderer`.

Measure after `pnpm build`:

```bash
gzip -c dist/index.js | wc -c
gzip -c dist/index-webgl2-only.js | wc -c
```

## Public API

```ts
import { Player, VERSION, FrameScheduler, PerfGuard, EventEmitter } from '@s2d/runtime';
import { createHeadlessRuntime } from '@s2d/runtime/headless';
import { Player as WebGL2Player } from '@s2d/runtime/webgl2-only';
```

### `class Player`

```ts
class Player {
  static create(options: PlayerOptions): Promise<Player>;

  readonly backend: 'webgpu' | 'webgl2' | null;
  readonly perfMs: number;

  play(animationName: string): void;
  pause(): void;
  resume(): void;
  stop(): void;
  setInput(name: string, value: number | boolean): void;
  setTime(seconds: number): void;
  tick(deltaMs: number): void;
  start(): void;
  dispose(): void;

  on<K>(event: K, handler: PlayerEventHandler<K>): void;
  off<K>(event: K, handler: PlayerEventHandler<K>): void;
}
```

The constructor is private; only `Player.create` is supported. `create`
sequences: fetch `src` → `loadScene` → fetch+decode atlas → init renderer
→ build skeleton/mixer/state-machine → fire `ready`.

### `PlayerOptions`

```ts
interface PlayerOptions {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  src: string | ArrayBuffer;
  atlas: string | ArrayBuffer | ImageBitmap;
  preferredBackend?: 'webgpu' | 'webgl2' | 'auto'; // default 'auto'
  autoStart?: boolean;        // default true
  pauseOffscreen?: boolean;   // default true
  pixelRatio?: number;        // default devicePixelRatio
}
```

### `PlayerEvents`

```ts
interface PlayerEvents {
  ready: void;
  event: { name: string; data?: unknown };
  transition: { from: string; to: string };
  error: Error;
}
```

`ready` fires once. `event` fires per animation event sampled in the
mixer. `transition` fires when the state machine swaps states. `error`
fires on a non-fatal sim or render error — the Player keeps running.

### `createHeadlessRuntime(options)`

```ts
interface HeadlessOptions {
  src: ArrayBuffer | Uint8Array;
  animation?: string;
}
interface HeadlessRuntime {
  tick(deltaMs: number): void;
  setInput(name: string, value: number | boolean): void;
  setTime(seconds: number): void;
  metrics(): { elapsedMs: number; ticks: number; lastBones: Float32Array; boneCount: number };
  pose(): Pose;
  skeleton(): Skeleton;
  dispose(): void;
}
```

Deterministic: identical input → identical bone matrices. Used by
`s2d-bench` (in `@s2d/qa`) for CI.

## Lifecycle

```
Player.create(opts)
   ├── loadSceneAndAtlas(opts.src, opts.atlas)
   ├── new Renderer(...).init(canvas)
   ├── createSkeleton(scene.bones)
   ├── new AnimationMixer(boneCount)
   ├── (optional) new StateMachineRuntime(scene.stateMachine, mixer, animations)
   ├── emit('ready')
   └── if autoStart → scheduler.start()

Per-frame (rAF or manual tick(dt)):
   1. stateMachine?.tick(dt)
   2. mixer.tick(dt, pose, eventSink?)
   3. applyPoseToSkeleton(pose, skeleton)
   4. solveFK(skeleton)
   5. getSkinningMatrices(skeleton, boneScratch)
   6. renderer.setBoneMatrices(...)
   7. renderer.drawScene(renderScene, nowMs)
   8. perfGuard.record(frameMs)

dispose()
   ├── scheduler.stop()
   ├── intersectionObserver.disconnect()
   └── renderer.destroy()
```

## Adaptive frame-skip

`PerfGuard` keeps a 60-frame ring buffer plus an EMA of frame times.
`shouldSkip(priority)` returns `true` for optional work when the EMA
crosses the 16 ms budget:

| Priority | Skip when |
|---|---|
| `offscreen-anim` | EMA > 16 ms |
| `blend-tree` | EMA > 16 ms at half rate; EMA > 24 ms always |
| `events` | EMA > 24 ms |

Rendering is **never** skipped — visual smoothness > simulation accuracy
by design.

## Cross-instance caching

`RendererPool` (in `instance-cache.ts`) caches GPU pipelines and atlas
uploads keyed by `(adapterId, resourceKey)`. Multiple Players on the
same adapter share these resources via refcounted acquire/release. The
cache is advisory: when only one Player is alive, behaviour is identical
to no-cache.

## What this package does NOT do

- **No IK.** Runtime never imports `@s2d/skeleton/ik.ts` or
  `constraints.ts`. IK is baked to FK at export time (PLAN §16).
- **No auto-weight or weight painting.** `@s2d/skinning`'s editor
  surface is tree-shaken out.
- **No editor structural ops.** `@s2d/skeleton`'s `addBone`,
  `removeBone`, etc. are not reachable from `Player`.
- **No file write.** `serializeScene` lives in `@s2d/format`; the
  runtime is read-only.
- **No DOM assumptions** beyond the canvas. The Player works inside a
  worker against an `OffscreenCanvas`. `IntersectionObserver`-based
  auto-pause is opt-in (and silently no-op'd outside the DOM).

## Performance guarantees

- **Zero allocations per frame** in the steady state. The mixer's scratch
  pose, the skinning matrix scratch buffer, and the Renderer's Scene
  command array are all pre-allocated at `create()`.
- **One rAF cycle** per visible frame. Off-screen → scheduler stops
  outright (no spin).
- **Deterministic given inputs.** The GPU Player and the headless
  runtime use the exact same call sequence (mixer → skeleton → FK), so
  CI benchmarks reproduce production frames bit-for-bit on the CPU side.

## Dependencies

Workspace (all bundled in the final ESM artifact):

- `@s2d/format` — scene reader
- `@s2d/renderer` — WebGPU/WebGL2 backend
- `@s2d/skeleton` — FK + skinning matrix packer (IK / editor surface
  tree-shaken out)
- `@s2d/animation` — sampler + mixer + pose
- `@s2d/state-machine` — runtime tick
- `@s2d/skinning` — only the shader-bridge layout constants; no
  auto-weight code reaches the bundle
- `@s2d/math` — quantization helpers shared with the format reader

No peer deps. No browser polyfills.

## Versioning

Pre-1.0. Any change to the `Player` method shapes, `PlayerOptions`, or
`PlayerEvents` requires a changeset note. The size budget is a stability
guarantee — any release that ships above 30 KB gz is a regression.
