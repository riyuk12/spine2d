# @s2d/runtime

Shippable embed-anywhere player for `.s2d` motion-graphics scenes. WebGPU
primary, WebGL2 fallback, **< 30 KB gz total**.

## Install

```bash
pnpm add @s2d/runtime
```

## Quick start

```ts
import { Player } from '@s2d/runtime';

const canvas = document.querySelector('canvas')!;
const player = await Player.create({
  canvas,
  src: '/character.s2d',
  atlas: '/character.ktx2',
});

player.play('idle');
player.setInput('speed', 0.5);
player.setInput('jump', true);        // trigger
player.on('event', ({ name }) => console.log('anim event:', name));
player.on('transition', ({ from, to }) => console.log(`${from} → ${to}`));
```

## API

### `Player.create(options)`

```ts
interface PlayerOptions {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  src: string | ArrayBuffer;
  atlas: string | ArrayBuffer | ImageBitmap;
  preferredBackend?: 'webgpu' | 'webgl2' | 'auto'; // default: 'auto'
  autoStart?: boolean;        // default: true
  pauseOffscreen?: boolean;   // default: true
  pixelRatio?: number;        // default: devicePixelRatio
}
```

### Instance methods

| Method | Purpose |
|---|---|
| `play(animationName)` | Set the default state of the mixer / state machine. |
| `pause()` / `resume()` / `stop()` | Control the rAF loop. |
| `setInput(name, value)` | Forward to the state machine. |
| `setTime(seconds)` | Scrub all active layers. |
| `tick(deltaMs)` | Manual tick (use with `autoStart: false`). |
| `start()` | Resume the rAF loop. |
| `dispose()` | Tear down GPU + observers + handlers. |
| `on(event, h)` / `off(event, h)` | Pub-sub on `ready` / `event` / `transition` / `error`. |

## Bundle entry points

| Import path | Includes | Target gz |
|---|---|---|
| `@s2d/runtime` | WebGPU + WebGL2 backends | < 20 KB |
| `@s2d/runtime/webgl2-only` | WebGL2 only — for legacy targets | < 12 KB |
| `@s2d/runtime/headless` | Sim-only runtime for Node + CI bench | n/a |

### Measure final size

```bash
pnpm --filter @s2d/runtime build
gzip -c packages/runtime/dist/index.js | wc -c
gzip -c packages/runtime/dist/index-webgl2-only.js | wc -c
```

## Frameworks

A separate `@s2d/react` package wraps the Player as a `<S2DPlayer>`
component. Vue / Svelte / Solid bindings can be authored against the same
class — the Player makes no DOM assumptions beyond the canvas it's handed.

## Adaptive frame skip

When the rolling EMA of frame times exceeds 16 ms, the runtime drops
optional simulation work in priority order:

1. Off-screen element animation updates (always)
2. State-machine blend-tree re-evaluation (half-rate; full skip at > 24 ms)
3. Event dispatch (only when > 24 ms)

Rendering is **never** skipped — visual smoothness beats simulation
accuracy by design.

## Headless

```ts
import { createHeadlessRuntime } from '@s2d/runtime/headless';

const rt = createHeadlessRuntime({ src: buf, animation: 'idle' });
for (let i = 0; i < 600; i++) rt.tick(16);
console.log(rt.metrics());
```

Used by `s2d-bench` (in `@s2d/qa`) for deterministic CI benchmarks.

## License

TBD.
