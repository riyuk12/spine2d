# `@s2d/renderer` — Contract

Module 4 of the spine2d plan. Owns rasterization of skinned 2D meshes.
Mobile-first: WebGPU primary, WebGL2 fallback, <30KB gz runtime budget.

## Public API

### `class Renderer implements IRenderer`

```ts
const r = new Renderer({ forceBackend?, dpr? });
await r.init(canvas);                       // picks backend, configures context
const atlasId = r.loadAtlas(bitmap);        // upload an atlas page
r.setBoneMatrices(matrices, boneCount);     // per-frame: replace bone texture
r.drawScene(scene, time);                   // per-frame: rasterize a Scene
r.resize(widthCss, heightCss, dpr?);
r.destroy();
```

`r.backend` is `'webgpu' | 'webgl2' | null` after `init`.

### `Scene`

```ts
interface Scene {
  viewProj: Float32Array;                              // mat4 col-major
  viewport: { width: number; height: number };
  clearColor: readonly [number, number, number, number]; // premultiplied
  commands: readonly DrawCommand[];
  commandCount: number;
}
```

Upstream owns the `commands` array — over-size it and update `commandCount`
each frame to avoid GC pressure.

### `DrawCommand`

```ts
interface DrawCommand {
  pipeline: 'skinned' | 'sprite' | 'debug-line';
  atlasId: number;
  blendMode: 'normal' | 'additive' | 'multiply' | 'screen';
  vertexOffset: number;   // byte offset into the shared vertex buffer
  indexOffset: number;    // index offset (not bytes) into shared index buffer
  indexCount: number;     // tris × 3
  boneBase: number;       // first bone of this rig in the bone texture
  sortKey: number;        // 24-bit signed; lower = behind
}
```

### Bone matrices

- Stored in a `rgba32float` 2D texture, width 256 texels.
- Each matrix is 6 floats `[a, b, c, d, tx, ty]` (column-major 2×3 affine)
  packed into 2 texels (8 floats; 2 are padding).
- Texture height grows in powers of two as bone count rises.
- `setBoneMatrices(arr, count)` expects `arr.length >= count * 6`. The
  backend re-packs into the padded layout internally.
- 128 matrices fit per row → 1024 bones in 8 rows.

### Vertex layout (skinned, 16 bytes / vertex)

| Offset | Field    | Format    |
|-------:|----------|-----------|
|      0 | position | f16 × 2   |
|      4 | uv       | u16 × 2   |
|      8 | boneIdx  | u8  × 4   |
|     12 | weight   | u8  × 4   |

`weight` is unorm — values 0..255 representing 0..1, sum to 255 across
the four influences per vertex.

### Vertex layout (sprite, 20 bytes / vertex)

| Offset | Field    | Format    |
|-------:|----------|-----------|
|      0 | position | f32 × 2   |
|      8 | uv       | f32 × 2   |
|     16 | color    | u8  × 4   |

## `IBackend`

Both backends implement `IBackend`. The interface is the seam — swap
backends without touching upstream code.

```ts
interface IBackend {
  readonly kind: 'webgpu' | 'webgl2';
  init(canvas): Promise<void>;
  loadAtlas(bitmap, opts?): number;
  setBoneMatrices(matrices, count): void;
  uploadMesh(vertices, indices): number;
  drawScene(scene, time): void;
  resize(w, h, dpr?): void;
  destroy(): void;
}
```

### Adding a backend

1. New file under `src/<backend>/backend.ts`.
2. Implement `IBackend`.
3. Update `Renderer.init` to detect + branch.
4. Share the `BatchBuilder` — it's backend-agnostic.

## Internals (not public, but documented for sister modules)

### Caches

- **Pipeline cache** — keyed by
  `(pipelineKind, blendMode, colorFormat, sampleCount)`.
- **Bind group cache** — keyed by `(atlasId, boneTexVersion, pipelineKind)`.
  Flushed on bone texture re-creation.

### Indirect draw

- One `drawIndexedIndirect` per fused command in WebGPU.
- `firstInstance` field of the indirect record is overloaded to carry
  the per-rig `boneBase` offset, so the vertex shader can compute its
  bone-row without a per-draw uniform update.

### Staging strategy

- Camera + indirect buffers are written each frame via `writeBuffer`.
- Large mesh uploads happen at load time (not per frame).
- Future work: ring-buffer mapped staging buffers for bone-matrix uploads
  to avoid the implicit copy in `writeTexture`.

## Performance targets

| Metric                            | Target                |
|-----------------------------------|-----------------------|
| Active rigged elements at 60 fps  | 100 on Snapdragon 7g1 |
| Draw calls                        | ≤ 1 per atlas page    |
| Per-frame allocations             | 0                     |
| Bundle gz                         | <14 KB (this package) |

## Test strategy

- `shaders.test.ts` — WGSL string-shape invariants (entry points, bindings).
- `batch-builder.test.ts` — grouping, sort key, indirect record layout,
  capacity growth.
- `camera.test.ts` — ortho projection, pan, zoom-at-pivot.

GPU integration tests live in `@s2d/qa` and run under headless Chromium
with WebGPU enabled.
