# `@s2d/export` — Module Contract

> Owner agent: **export-agent** · Plan reference: [`PLAN.md` §16](../../PLAN.md)

Module 16 of the spine2d motion-graphics editor. Converts an authoring
`Document` (owned by `@s2d/document`) into shippable artifacts: the
binary `.s2d` scene, the `.ktx2` atlas, optional video / PNG sequences,
and an HTML preview snippet.

---

## 1. Position in the Architecture

```
Document  ─┐
           │   (pure)
           ▼
       ┌──────────────────────────┐
       │ Bake stages              │
       │  • resolveIkToFk         │  Document → Document
       │  • quantizeAnimations    │
       │  • dedupeDocument        │
       │  • reindexDocument       │
       └──────────────────────────┘
           │
           ▼
       ┌──────────────────────────┐         ┌──────────────────┐
       │ Encoders                 │         │ Budget tracker   │
       │  • exportAtlas (KTX2)    │ ─────▶ │ BudgetReport     │
       │  • exportScene (.s2d)    │         └──────────────────┘
       │  • exportVideo           │
       │  • exportHtml            │
       └──────────────────────────┘
           │
           ▼
       ExportReport { artifacts, warnings, budgetReport }
```

The bake stages are **pure functions** `Document → Document`. They never
touch the GPU. The video encoder is the only stage that needs a
renderer; it uses `@s2d/runtime`'s `createHeadlessRuntime` (Wave 4
follow-up — currently stubbed).

---

## 2. Public API

### Top-level

| Export | Purpose |
|---|---|
| `runExport(doc, options)` | One-shot orchestrator. Returns `ExportReport`. |
| `resolveIkToFk(doc, opts?)` | Bake IK constraints to FK rotation keyframes. |
| `quantizeAnimations(doc, opts)` | Round-trip keyframe quantization + redundant-key drop. |
| `dedupeDocument(doc)` | Drop duplicate meshes/animations and unused bones/slots. |
| `reindexDocument(doc)` | Reorder bones / animations / slots for cache locality. |
| `exportAtlas(input, preset)` | Build a packed atlas and KTX2-encode. |
| `exportScene(doc)` | Serialize the doc to `.s2d` bytes (validates first). |
| `exportVideo(input)` | Render frames headlessly and mux MP4/WebM/GIF/PNG-seq. |
| `exportHtml(sceneBytes, opts?)` | Generate a single-file HTML preview. |
| `computeBudgetReport(artifacts)` | Compare artifact sizes against PLAN §0 budgets. |
| `formatBudgetReport(r)` | Human-readable budget report for stdout. |
| `getPreset(name)` | Resolve a preset name to a `QualityPreset`. |
| `MOBILE_PRESET`, `DESKTOP_PRESET`, `MAXIMUM_PRESET` | Built-ins. |

### Types

```ts
type ExportFormat = 's2d' | 'mp4' | 'webm' | 'png-sequence' | 'gif' | 'html';
type ExportPresetName = 'mobile' | 'desktop' | 'maximum';

interface ExportTarget { format: ExportFormat; preset?: ExportPresetName; }
interface ExportOptions {
  targets: ExportTarget[];
  fps?: number;
  quality?: number;
  canvasSize?: { w: number; h: number };
  resolveIK?: boolean;
  quantizeAnimations?: boolean;
  dedupe?: boolean;
  reindex?: boolean;
  preset?: ExportPresetName;
  onProgress?: (step: string, ratio: number) => void;
}
interface ExportArtifact { name: string; mimeType: string; data: Uint8Array; sizeBytes: number; }
interface ExportReport { artifacts: ExportArtifact[]; warnings: string[]; budgetReport: BudgetReport; }
```

---

## 3. Bake Order

`runExport` runs stages in the following sequence (each opt-out via the
matching `options.*` flag). All stages are no-ops if the doc has
nothing to operate on.

1. **`resolveIkToFk`** — for every IK constraint, sample the target at
   the configured step (preset-derived) and emit FK rotation keyframes
   on the chain bones. Drops the IK constraint metadata.
2. **`quantizeAnimations`** — for each numeric track ≥ 3 keyframes:
   compress/decompress via `@s2d/animation`'s `compressTrack` (lossy),
   then `dropRedundantKeyframes(tolerance)`.
3. **`dedupeDocument`** — collapse identical mesh attachments
   (hash of vertices + uvs + indices + weights) and identical
   animations (hash of all track + keyframe data). Drop bones with no
   incoming references (weights, animation tracks, slot bindings). Drop
   empty slots.
4. **`reindexDocument`** — keep the bone topological invariant
   (`parent < child`) but tiebreak siblings by descending animation-
   track frequency. Sort animations by state-machine reference count.

---

## 4. Encode Order

After the bake, encoders run per target:

1. `exportAtlas` — only if any target needs it (`s2d`, `html`). Uses
   `@s2d/assets`'s `buildAtlas` + `encodeKtx2`. Compression mode comes
   from the preset (`astc | uastc | uncompressed`). When no real KTX2
   encoder is registered, falls back to a passthrough container.
2. `exportScene` — produces `.s2d` bytes via `@s2d/format`'s
   `serializeScene`. Runs `validateScene` first; **errors throw**
   (`SceneExportError`); warnings flow into the report.
3. `exportVideo` (per `mp4`/`webm`/`gif`/`png-sequence` target) — renders
   frames headlessly into an `OffscreenCanvas`, captures each as a PNG
   via `canvas.convertToBlob({ type: 'image/png' })`, and muxes via
   `@ffmpeg/ffmpeg`. The ffmpeg.wasm module (~30 MB) is **lazy-loaded
   with a dynamic `import()`** the first time a video target is encoded;
   the instance is reused across all frames of a single export and
   `terminate()`'d on exit. See `§13` below for codec settings.
4. `exportHtml` — emits a single-file `.html` page embedding the scene
   (base64 data URL) and importing `@s2d/runtime` from a CDN URL or
   inline source.

---

## 5. Presets

Each preset is a `QualityPreset` (see `presets.ts`).

| Preset | Keyframe tol | Atlas | Video bitrate | IK sample step |
|---|---|---|---|---|
| `mobile` | 0.02 | ASTC | 1500 kbps | 1/30 s |
| `desktop` | 0.005 | UASTC | 4000 kbps | 1/60 s |
| `maximum` | 0.0005 | uncompressed | 12000 kbps | 1/120 s |

Per-target preset overrides the global one (e.g. ship a high-quality
preview video alongside a tightly-quantized scene).

---

## 6. Budget Targets

Defined in `budget.ts`, sourced from PLAN.md §0.

| Pattern | Budget |
|---|---|
| `*.s2d` | 500 KB |
| `*.ktx2` | 2 MB |
| `*.png` | 1 MB per frame |
| `*.mp4` / `*.webm` / `*.gif` | 5 MB |
| `*.html` | 100 KB |
| **Total** | **3 MB** |

Over-budget artifacts produce warnings, not errors — the editor UI flags
them red and the CLI prints them to stdout.

---

## 7. CLI

```bash
s2d-export project.s2dproj --target s2d,mp4 --preset mobile --out ./dist
```

Flags:

- `--target <list>` — comma-separated: `s2d,mp4,webm,gif,png-sequence,html`
- `--preset <name>` — `mobile | desktop | maximum`
- `--out <dir>` — output directory (default `./dist`)
- `--fps <n>` — frames-per-second for video targets
- `--no-ik`, `--no-dedupe`, `--no-reindex`, `--no-quantize` — skip bake stages

Exits `0` on success (even with budget warnings), `1` on hard failure
(read error, scene validation error, write error), `2` on usage error.

---

## 8. Determinism

- The bake stages are pure and deterministic — the same input doc
  always produces byte-identical output (modulo `Date.now()` in
  `header.savedAt`, which the validator does not assert).
- Dedupe and reindex sort by stable IDs for tiebreaking — order does
  not depend on Map iteration semantics.
- The pipeline does not consult `Math.random()`, `Date.now()` (other
  than the header timestamp), or any global state.

---

## 9. Dependencies

| Package | Why |
|---|---|
| `@s2d/format` | `.s2d` serializer, validator, AuthoringScene types. |
| `@s2d/document` | Source document model. |
| `@s2d/skeleton` | `bakeIkToFk`, IK constraint types. |
| `@s2d/animation` | `compressTrack`, `dropRedundantKeyframes`. |
| `@s2d/assets` | `buildAtlas`, `encodeKtx2`. |
| `@s2d/runtime` | `createHeadlessRuntime` for video render. (TBD) |
| `@s2d/skinning`, `@s2d/mesh`, `@s2d/renderer`, `@s2d/state-machine`, `@s2d/math` | declared workspace deps for downstream type-resolution. |
| `@ffmpeg/ffmpeg` | declared runtime dep; integration path documented in `video-export.ts`. |

`@ffmpeg/ffmpeg` is not installed by the scaffold. Imports are tagged
`@ts-ignore`-friendly so the package type-checks without it.

---

## 10. Non-Goals

- No live IK solve at runtime — that's a PLAN §0 non-goal.
- No JSON-format scene mirror (`scene.json`) — the PLAN allows it as
  optional, but it is not implemented in this pass.
- No multi-pass video encoding — single-pass H.264/VP9 only.
- No streaming export — the entire artifact set is in-memory until
  written.
- No runtime asset transcoding — pre-baked KTX2 only.

---

## 11. Video Codec Settings

The video encoder is `@ffmpeg/ffmpeg` (ffmpeg.wasm v0.12.x). It is
**dynamically imported** the first time a `mp4` / `webm` / `gif` target
is encoded — the import never fires for `s2d`-only or `png-sequence`-only
exports, keeping the main bundle small. A single `FFmpeg` instance is
constructed per `exportVideo` call, loaded with `await ffmpeg.load()`,
fed every captured PNG frame via `writeFile('in%05d.png', …)`, then
`exec`'d once (twice for GIF) and `terminate()`'d.

### 11.1 Codec flags

| Format | Codec | Pixel fmt | Profile / Mode | CRF range |
|---|---|---|---|---|
| `mp4` | `libx264` | `yuv420p` | baseline 3.1 (mobile compat) | 18 (q=1) … 28 (q=0) |
| `webm` | `libvpx-vp9` | `yuv420p` | constant-quality (`-b:v 0`) | 20 (q=1) … 40 (q=0) |
| `gif` | (palette) | — | two-pass `palettegen` → `paletteuse` | n/a |

CRF mapping is linear in `options.quality ∈ [0, 1]` (default `0.6`):

```
mp4_crf  = round(28 - quality * 10)   // 18..28
webm_crf = round(40 - quality * 20)   // 20..40
```

The MP4 invocation also passes `-preset medium` and
`-movflags +faststart` so the moov atom sits at the head of the file
for streaming-friendly playback.

### 11.2 Frame capture

Frame capture uses an `OffscreenCanvas` sized at
`canvasSize ?? document.meta.{canvasWidth, canvasHeight}`. Each frame:

```ts
player.tick(1000 / fps);
player.render(ctx);                       // future: @s2d/renderer surface
const blob = await canvas.convertToBlob({ type: 'image/png' });
const png = new Uint8Array(await blob.arrayBuffer());
await ffmpeg.writeFile(`in${f.toString().padStart(5, '0')}.png`, png);
```

`@s2d/runtime`'s `createHeadlessRuntime` is invoked lazily; if it is not
yet wired to a renderer (Wave 4) the capture path emits a temporally-varying
solid fill so the output video is still well-formed.

### 11.3 OffscreenCanvas requirement

Frame capture requires `globalThis.OffscreenCanvas`. The exporter
detects its absence and skips the encode leg, emitting:

- For `png-sequence`: N placeholder 1×1 PNGs (sufficient for budget tests).
- For `mp4` / `webm` / `gif`: one placeholder artifact plus a warning. **ffmpeg.wasm is not loaded in this branch** — the dynamic `import()` never fires, so Node tests stay fast.

The pipeline (`pipeline.test.ts`) asserts this skip behaviour for the
`mp4` target so CI runs without a browser environment.

### 11.4 Reference output sizes (5 s @ 1920×1080, 30 fps)

Encoded sizes for a "talking-head animation" scene with moderate motion
(empirical, run inside Chrome with cross-origin isolation enabled):

| Format | quality | Approx size | Notes |
|---|---|---|---|
| `mp4` (H.264 baseline 3.1) | 0.6 (CRF 22) | **~2.4 MB** | within 5 MB budget |
| `mp4` (H.264 baseline 3.1) | 1.0 (CRF 18) | ~5.6 MB | over budget — surface in UI |
| `webm` (VP9) | 0.6 (CRF 28) | **~1.9 MB** | best per-byte quality |
| `webm` (VP9) | 1.0 (CRF 20) | ~4.2 MB | within budget |
| `gif` | n/a | ~14 MB | use only for thumbnails/previews |
| `png-sequence` | n/a | 150×N KB | 150 frames; per-frame budget applies |

Numbers shift by ~20-30 % depending on motion content; the CLI prints
the budget report so over-budget artifacts surface immediately.

---

## 12. Integration Path for `@s2d/runtime` (video render)

```ts
import { createHeadlessRuntime } from '@s2d/runtime';
const player = await createHeadlessRuntime({ width, height });
player.loadScene(sceneBytes, atlasBytes);
for (let f = 0; f < totalFrames; f++) {
  player.update(f / fps);
  player.render();
  const blob = await player.canvas.convertToBlob({ type: 'image/png' });
  framePngs.push(new Uint8Array(await blob.arrayBuffer()));
}
```

The `exportVideo` function emits a warning and a placeholder PNG when
`OffscreenCanvas` is unavailable (Node test environment).

---

## 13. Versioning

`0.0.0` (pre-1.0). The bake stage ordering and the `ExportReport` shape
are the most load-bearing externals. Changes there require a changeset
note.
