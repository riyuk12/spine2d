# Spine2D — Web-Based Motion Graphics Editor

A lightweight, WebGPU-powered 2D rigging and animation editor (Spine/Rive/Live2D-class), targeting 100+ simultaneously animated rigged elements on mid-range mobile devices.

This document is the master plan. It is organized so that each numbered module is independently scopeable by a separate agent, with explicit contracts (inputs, outputs, file formats, APIs) between modules.

---

## 0. Product Definition

### Vision
A browser-based authoring tool for interactive 2D character animation and motion graphics. Designers import artwork (PNG/PSD/SVG), build mesh deformers, attach bones, paint vertex weights, animate via timeline + state machine, and ship a tiny binary file + JS runtime to any web/mobile target.

### Differentiators
- **Mobile-first runtime** (<30KB gz, WebGPU primary, WebGL2 fallback)
- **100 rigged elements at 60fps on Snapdragon 7-gen** baseline
- **Single binary file format** (no JSON parse at runtime)
- **GPU skinning + GPU animation sampling** where possible

### Non-Goals (v1)
- 3D / depth
- Live cloud collaboration (single-user local-first)
- Native iOS/Android runtimes (web only first)
- Vector path rendering at runtime
- Complex post-effect filter graph
- Inverse Kinematics solved at runtime (bake to FK at export)

### Success Metrics
| Metric | Target |
|---|---|
| Runtime bundle | <30KB gz |
| Cold-load + first-frame | <300ms on 4G |
| Frame budget (100 elements, mid-tier Android) | <12ms total |
| Editor cold start | <2s |
| Max scene elements (editor) | 500 |
| Max bones per skeleton | 128 |
| Max vertices per mesh | 1024 |

---

## 1. System Architecture

```
┌──────────────────────────────────────────────────────────┐
│                       EDITOR (heavy)                     │
│  React UI ─── Editor Core ─── WebGPU Renderer            │
│      │             │                  │                  │
│      └── Tools  ── Document ── Asset Pipeline            │
│                       │                                  │
│                       ▼                                  │
│              ┌────────────────┐                          │
│              │  .s2d  format  │  (binary, FlatBuffers)   │
│              │  .ktx2 atlas   │  (compressed texture)    │
│              └────────────────┘                          │
│                       │                                  │
└───────────────────────┼──────────────────────────────────┘
                        ▼
┌──────────────────────────────────────────────────────────┐
│                      RUNTIME (lean)                      │
│  Loader ── Animation Sampler ── State Machine            │
│              │                        │                  │
│              └──── GPU Renderer ──────┘                  │
└──────────────────────────────────────────────────────────┘
```

### Module Boundaries
| Module | Owner Agent | Depends On |
|---|---|---|
| 2. Math & Core Types | core-agent | — |
| 3. File Format (.s2d) | format-agent | 2 |
| 4. Renderer (WebGPU) | render-agent | 2 |
| 5. Asset Pipeline | asset-agent | 2, 3 |
| 6. Mesh System | mesh-agent | 2, 4 |
| 7. Skeleton System | skeleton-agent | 2 |
| 8. Skinning | skin-agent | 4, 6, 7 |
| 9. Animation System | anim-agent | 2, 7 |
| 10. State Machine | sm-agent | 9 |
| 11. Document Model & Undo | doc-agent | 2, 3 |
| 12. Editor UI Shell | ui-agent | 11 |
| 13. Viewport & Tools | viewport-agent | 4, 11, 12 |
| 14. Timeline | timeline-agent | 9, 12 |
| 15. Runtime Library | runtime-agent | 3, 4, 7, 8, 9, 10 |
| 16. Export Pipeline | export-agent | 3, 5, 15 |
| 17. Testing & Perf Harness | qa-agent | all |

---

## 2. Math & Core Types

**Goal:** Zero-allocation math layer used by every other module.

### Deliverables
- `Vec2`, `Vec3`, `Vec4`, `Mat3`, `Mat4`, `Quat` — all as `Float32Array` views, all operations take an out-param.
- AABB / OBB primitives.
- Transform composition helpers (TRS).
- Bezier curve evaluation (cubic + ease tangents).
- Fixed-point quantization helpers (float ↔ int8/int16) for serialization.
- Typed-array pool / arena allocator.

### Contract
- Library is **pure TS**, zero runtime deps, ESM, tree-shakable.
- No method ever allocates inside a render loop.
- Test coverage ≥ 95%.
- Re-export shape: `import { vec2, mat4, ... } from '@s2d/math'`.

### Reference
Mirror `gl-matrix` API ergonomics but customize for our hot paths.

---

## 3. File Format (.s2d)

**Goal:** Binary scene file readable with **zero parsing** (direct typed-array views over an ArrayBuffer).

### Format: FlatBuffers schema
```
.s2d
├── Header (magic, version, flags)
├── Atlas reference (filename, dims, format)
├── Bones[]          (parent index, bind matrix, length, name offset)
├── Meshes[]
│   ├── Vertices    (Float32Array: x, y, u, v)
│   ├── Indices     (Uint16Array)
│   ├── BoneIndices (Uint8Array × 4 per vertex)
│   └── Weights     (Uint8Array × 4 per vertex — quantized 0–255)
├── Slots[]         (draw order, default attachment, blend mode)
├── Animations[]
│   ├── BoneTracks[]   (bone idx, property, keyframes)
│   ├── DeformTracks[] (mesh idx, vertex offsets)
│   └── EventTracks[]
├── StateMachine
│   ├── States[]
│   ├── Transitions[]
│   └── Inputs[]
└── StringPool      (UTF-8, offset-indexed)
```

### Keyframe Encoding
- Time: `uint16` quantized (1ms resolution, max 65 s per clip)
- Value: `int16` quantized to property-specific range
- Tangent: `int8` × 2 (in/out)
- 8 bytes per keyframe vs 32+ in JSON

### Sibling Format: Editor Project File (.s2dproj)
- JSON for human-readable / VCS-friendly editing
- Editor saves both; export bakes `.s2d`
- Schema versioned with migrations

### Deliverables
- FlatBuffers `.fbs` schema
- TS reader/writer with strict types
- Migration framework
- Sample test fixtures
- Validator tool (`s2d-validate file.s2d`)

---

## 4. Renderer (WebGPU)

**Goal:** Custom minimal renderer specialized for skinned 2D meshes with batching.

### Architecture
```
Device ── Pipeline Cache ── Bind Group Cache
            │                     │
            ▼                     ▼
       SceneFrame { camera, atlas, boneTexture }
            │
            ▼
       Batch Builder → drawIndexedIndirect (one call per atlas page)
```

### Key Choices
- **One pipeline** for skinned meshes, one for unskinned sprites, one for debug.
- **Bone matrices in a 2D float texture** (rgba32float, 4 texels per matrix) — sampled in vertex shader; supports >1000 bones in a single bind.
- **Mesh vertex/index data uploaded once at load**, never per-frame.
- **Per-element uniform data** packed into a storage buffer indexed by instance ID.
- **Indirect draw** so culling on CPU writes a single count to GPU.
- **WGSL shaders** — see §8 for the skinning shader.

### Fallback
- WebGL2 path with same draw-batching shape; bone matrices in a float texture (same shader logic).
- Branch at boot, single `IRenderer` interface implemented twice.

### Deliverables
- `Renderer` class with `init(canvas)`, `loadScene(buffer)`, `render(time)`.
- WGSL shaders versioned alongside renderer code.
- Spector.js / WebGPU inspector integration in dev mode.

---

## 5. Asset Pipeline

**Goal:** Convert imported artwork → atlas + mesh-ready textures.

### Inputs
- PNG / JPG / WebP (single image)
- SVG (rasterized to PNG at user-specified DPI)
- PSD (parsed via `ag-psd`, each layer becomes an attachment)

### Process
1. Parse → extract layers as ImageBitmaps.
2. Trim transparent borders, compute pivot points.
3. Pack into atlas via **MaxRects** algorithm.
4. Generate mipmaps.
5. Compress to **KTX2 / Basis Universal** (UASTC for editor preview, ETC2 + ASTC for runtime).
6. Emit atlas descriptor (per-attachment UV rects, pivots, original size).

### Deliverables
- `AssetPipeline.import(file): Promise<Attachment[]>`
- `AssetPipeline.pack(attachments): Atlas`
- Runs in Web Worker via Comlink — never blocks UI.
- Atlas viewer panel in editor.

---

## 6. Mesh System

**Goal:** Authoring + runtime mesh data for image deformation.

### Editor Tools
- **Auto-mesh:** Delaunay over alpha-detected outline (configurable density).
- **Manual vertex add/remove/move.**
- **Edge insertion** (constrained Delaunay re-triangulation).
- **Mesh validation:** no degenerate triangles, no self-intersections.

### Data Layout (runtime)
```ts
interface Mesh {
  vertices: Float32Array;   // [x, y, u, v] × N
  indices: Uint16Array;     // triangles
  boneIndices?: Uint8Array; // [b0, b1, b2, b3] × N
  weights?: Uint8Array;     // [w0, w1, w2, w3] × N, 0–255
}
```

### Libraries
- `delaunator` for Delaunay.
- `earcut` for hole-aware triangulation of SVG paths.
- Custom alpha-outline tracer (Moore neighbor or marching squares).

### Free-Form Deform Animation
- Per-frame vertex offsets stored as `int16` deltas from rest pose.
- Sparse encoding — only animated vertices stored per track.

---

## 7. Skeleton System

**Goal:** Bone hierarchy + pose management.

### Data Model
```ts
interface Bone {
  parent: number;     // -1 for root
  name: string;
  length: number;
  bindLocal: Mat3;    // setup pose, local space
  // runtime state:
  local: Mat3;        // current local transform
  world: Mat3;        // computed each frame
  inverseBind: Mat3;  // precomputed at load
}
```

### Operations
- **FK solve:** walk hierarchy depth-first, multiply parent×local → world.
- **Dirty propagation:** mark subtree dirty when a bone changes.
- **Setup vs animation pose:** maintain both, animation = delta from setup.
- **No runtime IK** — IK baked to FK at export time. Editor has IK preview only.

### Editor IK (preview only)
- 2-bone IK analytic solver
- FABRIK for longer chains
- IK constraints stored in project file, baked at export to FK keyframes.

---

## 8. Skinning

**Goal:** GPU-side Linear Blend Skinning of meshes by bones.

### WGSL Vertex Shader Core
```wgsl
@vertex
fn vs_main(in: VertexIn) -> VertexOut {
  let m0 = sampleBoneMatrix(in.boneIdx.x);
  let m1 = sampleBoneMatrix(in.boneIdx.y);
  let m2 = sampleBoneMatrix(in.boneIdx.z);
  let m3 = sampleBoneMatrix(in.boneIdx.w);
  let skinned = m0 * in.w.x + m1 * in.w.y + m2 * in.w.z + m3 * in.w.w;
  let world = skinned * vec3(in.pos, 1.0);
  out.position = camera.viewProj * vec4(world.xy, 0.0, 1.0);
  out.uv = in.uv;
  return out;
}
```

### Editor: Weight Painting
- Brush tool: radius, falloff curve, mode (add/subtract/smooth/replace).
- Auto-weight: **bone heat diffusion** over mesh graph (Pinocchio-style simplified).
- Visualization: per-bone color overlay, total-weight error check (must sum to 1.0 per vertex).

### Quantization
- Weights stored as `uint8`, normalized so sum = 255.
- 4 bone influences max per vertex.

---

## 9. Animation System

**Goal:** Timeline-driven property animation with state-machine blending.

### Track Types
| Track | Property | Encoding |
|---|---|---|
| BoneTransform | translate, rotate, scale | int16 keyframes |
| Deform | per-vertex offset | int16 sparse |
| SlotColor | rgba tint | uint8 |
| SlotAttachment | attachment swap | uint16 index |
| DrawOrder | slot order | uint8 array |
| Event | named callback | string ref |

### Interpolation
- Stepped, linear, cubic Bézier (4 control points per keyframe pair).
- Tangents stored quantized — solver uses lookup-table-accelerated cubic root finder.

### Sampling
- Animation sampler maintains a `cursor` per track for O(1) sequential sampling.
- Random seek is O(log n) binary search.
- Output written into a flat `PoseBuffer` (bone transforms array), uploaded to bone texture each frame.

### Mixing
- Multiple animations playable simultaneously, each with weight + time.
- Per-bone mix masks (e.g., upper-body animation overrides lower).
- Crossfade duration handled at state machine layer.

### Deliverables
- `AnimationSampler` class
- `Pose` data structure
- Curve editor data model (separate from runtime — editor only)

---

## 10. State Machine

**Goal:** Interactive animation graphs.

### Concepts
- **States:** play one animation (or blend tree).
- **Transitions:** triggered by input expressions; duration; interruptible flag.
- **Inputs:**
  - `bool` (e.g., `isWalking`)
  - `number` (e.g., `speed`)
  - `trigger` (one-shot, auto-consumed)
- **Blend Trees:**
  - 1D blend (speed → idle/walk/run)
  - 2D blend (direction → 4/8-way locomotion)

### Editor
- Node-graph view (React Flow or custom).
- Conditions UI: `input op value` rows + AND/OR groups.
- Live testing panel: scrub inputs, see state.

### Runtime
- Flat array of states + flat transitions table.
- Tick: evaluate active state's outgoing transitions → if any fire, start crossfade.
- Zero allocations per tick.

---

## 11. Document Model & Undo

**Goal:** Single source of truth for the editor; deterministic undo/redo.

### Architecture
- **Immutable document tree** (structural sharing) via Immer or custom.
- **Command pattern:** every mutation is a `Command` with `do()` / `undo()` and a serializable payload.
- Commands are the **only** way to mutate state — UI dispatches commands, never writes directly.
- Commands appended to a stack; redo branch discarded on new command after undo.
- Selection state is **outside** the document (not undoable by default — configurable per tool).

### Persistence
- Autosave to IndexedDB every 5s if dirty.
- Export-on-save writes both `.s2dproj` (JSON) and `.s2d` (binary) into a virtual filesystem.
- "Save as file" → File System Access API where supported.

### Schema
- All entities have stable UUIDs.
- References are by ID, not by index, in the project file.
- Indices are computed at export time.

---

## 12. Editor UI Shell

**Goal:** Application chrome — layout, panels, theming, hotkeys.

### Tech
- **React 19** + TypeScript strict
- **Zustand** for ephemeral UI state
- **Tailwind CSS** + CSS variables for theming
- **Radix UI** primitives (menus, dialogs, popovers)
- **Tauri-compatible** code path (future desktop wrap, no Electron lock-in)

### Layout
```
┌────────────────────────────────────────────────────────┐
│ Top Bar: file menu · edit · view · play · export       │
├────────┬─────────────────────────────────┬─────────────┤
│        │                                 │             │
│ Tools  │      Viewport (Canvas/WebGPU)   │ Inspector   │
│ Palette│                                 │             │
│        │                                 │             │
│        ├─────────────────────────────────┤             │
│        │ Timeline · Dope Sheet · Curves  │             │
├────────┴─────────────────────────────────┴─────────────┤
│ Bottom: state · zoom · fps · cursor pos                │
└────────────────────────────────────────────────────────┘
```

### Panels (dockable)
- Hierarchy / Scene Tree
- Asset Browser
- Inspector (context-sensitive)
- Timeline + Curve Editor
- State Machine Editor
- Atlas Viewer
- Performance HUD (dev)

### Hotkey System
- Centralized registry, contextual (active tool determines bindings).
- Customizable, persisted in localStorage.
- Visual cheatsheet (`?` overlay).

### Theming
- Dark default + light + high-contrast.
- Density: comfortable / compact.

---

## 13. Viewport & Tools

**Goal:** Interactive editing surface.

### Viewport
- WebGPU canvas with overlay SVG layer for gizmos / handles.
- Camera: pan (space + drag), zoom (wheel), fit (F), 100% (1).
- Grid + rulers + snap (toggleable).
- Onion skinning (prev/next frame ghosting).

### Tool Modes (mutually exclusive)
| Tool | Hotkey | Purpose |
|---|---|---|
| Select | V | Pick / move / rotate / scale via bbox gizmo |
| Bone | B | Create bone chain by clicking |
| Mesh | M | Edit mesh vertices |
| Weight | W | Paint per-bone weights |
| Pose | P | Manipulate bones in current frame |
| IK | I | Place IK target (preview) |
| Pan | H | Hand tool |

### Gizmos
- Translate / Rotate / Scale handles (Blender-style: G/R/S quick keys too).
- Snap targets: grid, other vertices, bone tips, midpoints.
- Numeric input overlay while dragging.

### Tool Implementation
- Each tool is a class with `onPointerDown/Move/Up/Wheel/Key` hooks.
- Tools dispatch commands; never mutate state directly.

---

## 14. Timeline

**Goal:** Author keyframes, scrub, preview.

### Components
- **Track list** (left): properties grouped by entity, expandable.
- **Dope sheet** (center): keyframes as diamonds, drag to retime.
- **Time ruler:** frame numbers + seconds.
- **Playhead:** scrubable, snaps to frame.
- **Curve editor** (toggle view): Bezier handles for selected keyframes.

### Interactions
- Click property in inspector → "Add Keyframe" at playhead.
- Auto-key mode (toggle): any property change adds keyframe.
- Right-click keyframe → set interpolation type.
- Box-select keyframes; copy/paste at new time.
- Loop region markers.

### Performance
- Virtualized list (only render visible tracks).
- Keyframe diamonds rendered on a single canvas, not per-DOM.
- Debounced inspector binding for smooth scrubbing at 60fps.

---

## 15. Runtime Library

**Goal:** Tiny embed-anywhere runtime.

### Public API
```ts
import { Player } from '@s2d/runtime';

const player = await Player.create({
  canvas,
  src: '/character.s2d',
  atlas: '/character.ktx2',
});

player.play('idle');
player.setInput('speed', 0.5);
player.setInput('jump', true); // trigger
player.on('event', (name) => { /* ... */ });
```

### Capabilities
- Load `.s2d` + `.ktx2`, init WebGPU/WebGL2.
- Tick on `requestAnimationFrame` or manual.
- Multiple instances share atlas/pipeline cache.
- Auto-pause when offscreen (IntersectionObserver).
- Adaptive frame-skip on perf budget overrun.

### Size Budget
- Core: <20KB gz
- + WebGL2 fallback: +8KB gz
- Total: **<30KB gz**

### Distribution
- ESM + UMD
- Published as `@s2d/runtime`
- Optional React wrapper `@s2d/react` (separate package)

---

## 16. Export Pipeline

**Goal:** Convert project to shippable artifacts.

### Outputs
- `scene.s2d` (binary)
- `scene.ktx2` (atlas)
- Optional: `scene.json` (debug-readable mirror)
- Optional: video render (MP4/WebM via `ffmpeg.wasm`)
- Optional: PNG sequence
- Optional: HTML snippet (canvas + runtime import)

### Bake Steps
1. Resolve IK constraints → flatten to FK keyframes.
2. Quantize all numeric data per format spec.
3. Dedupe identical keyframes; drop redundant ones (e.g., constant value runs).
4. Compress atlas to KTX2/Basis.
5. Re-index entities by usage order (cache locality).
6. Run validator.

### Export UI
- Modal with target selection, quality/size presets, preview.
- Reports final file sizes vs budgets.

---

## 17. Testing & Performance Harness

**Goal:** Catch regressions, hit perf targets.

### Unit
- Vitest for math, file format round-trips, animation sampler edge cases.
- ≥85% coverage on core modules.

### Integration
- Playwright suite: load fixture, run for N frames, snapshot canvas, compare with golden image (threshold).

### Performance Bench
- Synthetic scenes: 1 / 10 / 100 / 500 elements.
- Track per-frame CPU + GPU on:
  - Pixel 6a (mid-tier Android)
  - iPhone 12 (baseline iOS)
  - Desktop Chrome (reference)
- CI gate: fail if any device drops >5% on regression.

### Fuzz
- Random scene generator → property animation → assert no NaN, no crashes.

---

## 18. Workflow / Multi-Agent Coordination

### Repo Layout
```
spine2d/
├── packages/
│   ├── math/              # Module 2
│   ├── format/            # Module 3
│   ├── renderer/          # Module 4
│   ├── assets/            # Module 5
│   ├── mesh/              # Module 6
│   ├── skeleton/          # Module 7
│   ├── skinning/          # Module 8
│   ├── animation/         # Module 9
│   ├── state-machine/     # Module 10
│   ├── document/          # Module 11
│   ├── editor-ui/         # Module 12
│   ├── viewport/          # Module 13
│   ├── timeline/          # Module 14
│   ├── runtime/           # Module 15
│   ├── export/            # Module 16
│   └── qa/                # Module 17
├── apps/
│   ├── editor/            # Vite app, composes editor packages
│   └── docs/              # Docusaurus or Astro
├── fixtures/              # Sample scenes for tests
└── PLAN.md                # This document
```

### Tooling
- **pnpm** workspaces
- **TypeScript project references** for incremental builds
- **Vite** for editor app, **tsup** for libraries
- **Changesets** for versioning
- **Biome** (or ESLint + Prettier) for lint/format
- **Husky** + lint-staged
- **GitHub Actions** for CI (build, lint, test, perf bench)

### Agent Assignment Strategy
Run agents in parallel in this dependency order:

**Wave 1 (no deps)** — kick off concurrently:
- Module 2 (math)
- Module 12 (UI shell skeleton — no backend yet, mocked data)
- Module 17 (perf harness scaffold)

**Wave 2** — after math:
- Module 3 (format)
- Module 4 (renderer)
- Module 7 (skeleton)

**Wave 3** — after format/renderer/skeleton:
- Module 5 (assets)
- Module 6 (mesh)
- Module 8 (skinning)
- Module 9 (animation)
- Module 11 (document/undo)

**Wave 4** — after wave 3:
- Module 10 (state machine)
- Module 13 (viewport + tools)
- Module 14 (timeline)
- Module 15 (runtime)

**Wave 5** — final integration:
- Module 16 (export)
- End-to-end fixtures
- Editor app assembly

### Inter-Agent Contracts
- Every package exports types + functions through a single `index.ts`.
- No deep imports across packages.
- Breaking changes require a changeset note.
- Each module ships with a `CONTRACT.md` documenting its public API and example usage.

---

## 19. User Workflows (UX Scenarios)

### Workflow A: "Animate a Character"
1. **New Project** → pick canvas size, FPS (default 60).
2. **Import PSD** → layers appear in Hierarchy as slot-attachments.
3. **Switch to Bone tool** → click-drag to draw skeleton hierarchy over the art.
4. **Switch to Mesh tool** → select an attachment, click "Auto Mesh" → adjust density.
5. **Switch to Weight tool** → either "Auto-Weight" or paint manually.
6. **Switch to Pose tool** → enable auto-key, scrub timeline, manipulate bones at each keyframe.
7. **State Machine** → create `idle`, `walk` states; add `speed` input; connect transitions.
8. **Preview** → press Play; toggle inputs in test panel.
9. **Export** → choose web target, save `.s2d` + `.ktx2`.

### Workflow B: "Background Element with Free-Form Deform"
1. Import single PNG (e.g., a flag).
2. Mesh tool → manual grid mesh.
3. No bones — directly keyframe vertex positions (deform track).
4. Timeline → set loop region; play; tweak.
5. Export.

### Workflow C: "Touch-up an Existing Project"
1. Open `.s2dproj` from recent files.
2. Editor restores window state, last selection, timeline position.
3. Make changes; autosave kicks in.
4. Cmd+E → re-export.

---

## 20. Open Questions / Future

- **Vector rendering** — rasterize-at-edit vs runtime vector? (decision: rasterize, revisit when WebGPU compute path matures further)
- **Physics** — soft-body verlet for hair/cloth? (post-v1)
- **Audio sync** — waveform display on timeline? (post-v1)
- **Plugin API** — third-party tools/exporters? (post-v1)
- **Cloud / collaboration** — Yjs-based real-time? (v2)
- **Mobile editor** — read-only first; full edit far future.

---

## 21. Initial Milestones

| Milestone | Scope | Target |
|---|---|---|
| **M0 — Skeleton repo** | Monorepo, CI, math package | Week 1 |
| **M1 — Render rectangle** | WebGPU pipeline, atlas load, single textured quad on screen | Week 2 |
| **M2 — Bone hierarchy** | Skeleton authoring + FK visualization | Week 4 |
| **M3 — Mesh + skinning** | Auto-mesh, weight painting, GPU LBS | Week 7 |
| **M4 — Timeline** | Keyframe animation of bones | Week 9 |
| **M5 — State machine** | Crossfade, inputs, blend trees | Week 11 |
| **M6 — Runtime** | <30KB embed runtime, sample HTML page | Week 12 |
| **M7 — Polish** | Export pipeline, docs, demo scenes | Week 14 |

---

End of plan.
