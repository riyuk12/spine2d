# `@s2d/assets` — Contract

> Module 5 of the spine2d motion-graphics editor. Converts imported artwork
> (PNG / JPG / WebP / SVG / PSD) into packed, mip-mapped, KTX2-encoded
> texture atlases — entirely off the main thread.

## Position in the Architecture

```
Editor UI ──► AssetPipeline (main-thread proxy)
                    │  Comlink
                    ▼
            asset-worker.ts (Web Worker)
                    │
   ┌────────────────┼────────────────┐
   ▼                ▼                ▼
 import/*       packer/*         compress/*
 (decode)       (MaxRects)       (KTX2/Basis)
```

All decode / pack / encode work runs in a `Worker`. The main thread only
holds an `AssetPipeline` instance (Comlink proxy) and passes `File` objects
in / `ImageBitmap` + atlas descriptors out. `ImageBitmap` is transferable,
so cross-thread cost is effectively zero-copy.

## Public Entry Points

```ts
import { AssetPipeline } from '@s2d/assets';

const pipeline = new AssetPipeline();
const assets   = await pipeline.importFiles(droppedFiles);  // File[] -> ImportedAsset[]
const atlas    = await pipeline.buildAtlas(assets, 2048);   // ImportedAsset[] -> Atlas
const ktx2     = await pipeline.compressKtx2(atlas);        // Atlas -> Uint8Array
pipeline.dispose();
```

The same surface is also available as pure functions for callers that do
not want to spin a worker (tests, CLI tools):

```ts
import {
  importPNG, importSVG, importPSD,
  trimAlpha, buildAtlas, packMaxRects,
  generateMipmaps, encodeKtx2, decodeKtx2,
} from '@s2d/assets';
```

## Core Types

```ts
interface ImportedAsset {
  id: string;
  name: string;
  bitmap: ImageBitmap;              // trimmed, opaque-pixel envelope
  pivot: { x: number; y: number };  // in original-image space
  originalSize: { w: number; h: number };
  trimmedRect: { x: number; y: number; w: number; h: number };
}

interface AtlasRect {
  assetId: string;
  x: number; y: number; w: number; h: number;
  rotated: boolean;                 // always false in v1
}

interface Atlas {
  width: number;
  height: number;
  format: 'rgba8' | 'ktx2';
  data: ImageBitmap | Uint8Array;   // ImageBitmap for rgba8, bytes for ktx2
  rects: AtlasRect[];
}
```

## Importers

| Source | Function | Behavior |
| --- | --- | --- |
| PNG / JPG / WebP / GIF / BMP | `importPNG(file)` | `createImageBitmap` decode, trim transparent borders. |
| SVG | `importSVG(file, dpi)` | Parse intrinsic size from root attrs / viewBox, rasterize at `dpi/96` scale via `createImageBitmap(blob, { resizeWidth, resizeHeight })`. |
| PSD | `importPSD(file)` | `ag-psd` parse; depth-first walk; each non-empty, visible *leaf* layer becomes an `ImportedAsset`. Layer names preserved. Groups recursed. |

Each importer applies `trimAlpha` and computes a default pivot at the visual
center of the original (pre-trim) image. Downstream tools may override the
pivot.

## Trimming

`trimAlpha(bitmap, threshold = 0)` scans `ImageData` for the tight
bounding box of pixels with `alpha > threshold` and returns a cropped
`ImageBitmap` plus the rect it occupied in the source. Fully transparent
bitmaps yield a 1×1 placeholder and `rect.w === rect.h === 0`.

The internal `findAlphaBounds` helper is exported privately for unit tests
so trim behavior can be verified without a real `OffscreenCanvas`.

## Packing — MaxRects / BSSF

`packMaxRects(assets, maxSize = 2048)` and the lower-level `packBin` use
the **Best Short Side Fit** heuristic from Jukka Jylänki's 2010 survey.

- Single-bin packer. Caller is responsible for retrying with a larger
  `maxSize` on failure. `AssetPipeline.buildAtlas` already implements the
  doubling strategy: `maxSize → maxSize*2 → … → 8192`.
- Items are sorted by descending area before placement.
- Rotation is **disabled** in v1; every `AtlasRect.rotated` is `false`.
- Returns `null` (resp. `unplaced.length > 0`) when an item cannot fit.

## Atlas Building

`buildAtlas(assets, maxSize)`:

1. Sort by area desc.
2. Call `packBin` against a `maxSize × maxSize` bin.
3. If anything is unplaced → return `null` so the caller can grow the bin.
4. Allocate an `OffscreenCanvas` sized to the next power-of-two of the
   tight used region (≤ `maxSize`), `drawImage` each asset at its placed
   rect, then `canvas.transferToImageBitmap()` to produce an
   `Atlas { format: 'rgba8', data: ImageBitmap }`.

## Mipmaps

`generateMipmaps(bitmap)` returns the full chain (level 0 + halvings) using
the 2D context's built-in downscale (close enough to a box filter for the
editor's preview path). Capped at 20 levels as a safety bound.

## KTX2 / Basis

Two encoder layers cooperate behind the `Ktx2Encoder` interface:

- `Ktx2Encoder` interface — `{ encode(rgba, w, h, opts?), decode?(bytes) }`,
  where `opts = { mode: 'ETC1S' | 'UASTC'; quality: number }`.
- `setKtx2Encoder(enc)` / `getKtx2Encoder()` — registry mutators.
- `encodeKtx2(atlas)` — uses the registered encoder if present, otherwise
  wraps raw RGBA8 in the legacy `[KTX2 magic][S2D! tag][u32 w][u32 h][pixels]`
  passthrough container (still produced as a fallback so Node-side tests and
  CLI tools can round-trip without pulling in WASM).
- `decodeKtx2(bytes)` — reads either format symmetrically.
- `registerBrowserKtx2Encoder()` — guarded by `typeof WebAssembly !==
  'undefined'`, dynamically `import()`s `./basis-encoder.js` and registers
  a `BasisKtx2Encoder` instance.

### `BasisKtx2Encoder`

Lives in `src/compress/basis-encoder.ts`. Emits real, spec-compliant KTX 2.0
files via [`ktx-parse`](https://www.npmjs.com/package/ktx-parse) (MIT,
zero-dep, ~30 KB minified, no WASM).

Encoding strategy:

1. If a `BasisTranscoder` has been registered via `setBasisTranscoder`, the
   incoming RGBA8 is handed off to it and the returned ETC1S / UASTC bytes
   are stamped into a `supercompressionScheme = NONE` container with the
   transcoder-reported `vkFormat`. This is the hook for the real Basis
   Universal WASM module (`basis_universal-wasm`, `basis_encoder`, etc.) —
   integrating one is a runtime-only change.
2. Otherwise the encoder writes RGBA8/sRGB (`VK_FORMAT_R8G8B8A8_SRGB`) with
   **ZLIB supercompression (scheme = 3)**. This is part of the KTX2 spec and
   yields a fully valid file the renderer can sample via
   `KHR_basis_compression`-aware loaders or a manual transcode in WebGPU.

Lazy module loading:

- `ktx-parse` and the ZLIB codec are pulled via dynamic `import()` on the
  first `encode` / `decode` / `warmup` call. The promises are cached on the
  module so subsequent calls are synchronous wrt. resolution.
- ZLIB resolves to Node's built-in `node:zlib` when present (server-side
  tests) and falls back to the optional `fflate` peer in browsers.
- **No top-level await** — importing the module is free.

Test-only helpers `__resetKtxParseForTests()` and `__resetZlibCodecForTests()`
clear the cached loaders.

### Migration path

When the Basis Universal WASM transcoder lands:

```ts
import { BasisKtx2Encoder } from '@s2d/assets/dist/compress/basis-encoder.js';
const enc = new BasisKtx2Encoder();
enc.setBasisTranscoder(myWasmTranscoder);
setKtx2Encoder(enc);
```

No other call site changes.

### Dependencies added for KTX2

| Package | Role | Install |
| --- | --- | --- |
| `ktx-parse` ^1.1.0 | KTX 2.0 container serializer | `dependencies` |
| `fflate` ^0.8.2 | Browser-side ZLIB codec | `optionalDependencies` |

## Worker Boundary

- Entry: `src/worker/asset-worker.ts` — exported as the `@s2d/assets/worker`
  subpath. The worker `Comlink.expose`s an object implementing
  `AssetPipelineAPI`.
- Client: `src/worker-client.ts` exports `AssetPipeline`, lazy-instantiates
  the worker via `new Worker(new URL('./worker/asset-worker.js', import.meta.url), { type: 'module' })`.
- Tests inject a stub Comlink endpoint via `AssetPipelineOptions.endpoint`.

## Dependencies

| Package | Status | Use |
| --- | --- | --- |
| `@s2d/math` (workspace) | declared | future hooks for transform math during pack/trim |
| `ag-psd` | declared, runtime peer | PSD layer decoding |
| `comlink` | declared, runtime peer | worker RPC |
| `ktx-parse` | declared, runtime peer | KTX 2.0 container serializer (BasisKtx2Encoder) |
| `fflate` | optional peer | Browser-side ZLIB codec for KTX2 supercompression |
| `typescript`, `tsup`, `vitest` | dev | build / test |

`ag-psd`, `comlink`, `ktx-parse`, and `fflate` are not installed by this
scaffold. Imports use `// @ts-ignore` *or* dynamic `import()` with a typed
shim so the package type-checks even without them; each is required at
runtime in the browser path it serves.

## Test Coverage

Tests run in **Node** (no `OffscreenCanvas` / `ImageBitmap`). They cover
the pure algorithms and the worker-client plumbing:

- `trim.test.ts` — `findAlphaBounds` on synthetic ImageData (zero-rect,
  full-rect, threshold behavior, single pixel).
- `maxrects.test.ts` — exhaustive overlap + bounds checks, unplaced reporting,
  degenerate inputs, rotation flag = false.
- `ktx2.test.ts` — passthrough round-trip + registered-encoder dispatch.
- `ktx2-basis.test.ts` — real `BasisKtx2Encoder` round-trip and ≥50%
  compression ratio at q=128. Each test self-skips with a console warning
  when `ktx-parse` (or, in pure browsers, `fflate`) is not installed, so the
  suite stays green pre-install.
- `pipeline.test.ts` — `AssetPipeline` lazy init, reuse, dispose, and explicit
  endpoint injection, with a `vi.mock`'d Comlink.

Browser-only paths (`OffscreenCanvas`-backed `trimAlpha`, `buildAtlas`,
`generateMipmaps`, the importers, the worker entry) are intentionally not
exercised in this lane — they live behind the worker and are covered by
the editor app's Playwright suite.
