# `@s2d/skinning` — Contract

Module 8 of the spine2d motion-graphics editor (PLAN.md §8). Owns
auto-weighting, weight painting, quantisation, validation, and the
shader-bridge packing layer that hands GPU-ready buffers to
`@s2d/renderer`.

This document is the stable public surface that other modules may rely
on. Anything not listed here is internal and may change without notice.

---

## 1. Scope

- **In:**
  - Bone-heat-diffusion auto-weighting (editor-time).
  - Weight-paint brush: add / subtract / smooth / replace, with
    gaussian / linear / constant falloff.
  - Laplacian smoothing across the mesh adjacency graph.
  - Quantisation `WeightLayer[] ⇄ SkinBinding` (largest-remainder,
    sum-to-255).
  - Validation against the renderer's vertex-format contract.
  - Packing into the exact float16/unorm16/uint8 layout the renderer
    uploads.

- **Out:**
  - Runtime LBS execution (that runs in the WGSL vertex shader, owned
    by `@s2d/renderer` §4 / §8).
  - Skeleton authoring & FK (`@s2d/skeleton`).
  - Mesh authoring (`@s2d/mesh`).
  - Animation / deform tracks (`@s2d/animation`).

---

## 2. Types

```ts
interface SkinBinding {
  meshId: string;
  vertexCount: number;
  boneIndices: Uint8Array;   // length === vertexCount × 4
  weights:     Uint8Array;   // length === vertexCount × 4, sum = 255
}

interface WeightLayer {
  boneIndex: number;
  values: Float32Array;      // length === vertexCount
}

interface PaintBrush {
  radius: number;
  falloff: 'gaussian' | 'linear' | 'constant';
  strength: number;          // [0, 1]
  mode: 'add' | 'subtract' | 'smooth' | 'replace';
}

interface ValidationIssue {
  severity: 'error' | 'warning';
  code: ValidationCode;
  vertex: number;            // -1 for global
  message: string;
}

const INFLUENCES_PER_VERTEX = 4;
const WEIGHT_UNORM_MAX      = 255;
```

`SkinBinding` is the on-the-wire format that `@s2d/format` writes into
`.s2d` and that `@s2d/renderer` uploads to the GPU directly.
`WeightLayer[]` is the editor-time authoring form — one dense float
array per bone, no top-K invariant. The `quantizeWeights` /
`dequantizeBinding` pair is the seam.

---

## 3. Public API

### Auto-weighting

```ts
autoWeight(mesh, skeleton, options: AutoWeightOptions): SkinBinding
computeWeightLayers(mesh, skeleton, boneList, opts): WeightLayer[]

interface AutoWeightOptions {
  meshId: string;
  sigmaScale?: number;        // default 0.25 × AABB diagonal
  occlusionCheck?: boolean;   // default false
  editState?: MeshEditState;  // required iff occlusionCheck === true
  boneSubset?: readonly number[];
}
```

- σ = `meshAabbDiagonal × sigmaScale` (Gaussian falloff
  `exp(-d² / σ²)`).
- `boneSubset` lets editors limit weighting to a "skinning rig" subset.
- Visibility pass casts the chord from vertex to closest point on the
  bone segment against `editState.constraints`. Constraint-crossing
  bones contribute zero weight. Approximation, not a full geodesic.

### Weight painting

```ts
applyBrush(layer, mesh, center, brush, adjacency?): WeightLayer
smoothWeights(layer, vertexCount, neighbors, iterations): WeightLayer
```

Both are pure. `applyBrush` returns the same `layer` reference when no
vertex falls within the brush — callers should use referential equality
to skip undo recordings.

`mode = 'smooth'` requires `adjacency` (build via
`buildAdjacency(mesh)` or the cached `getAdjacency(mesh)`); without it
the brush falls through to a no-op for that vertex.

Default iteration count for `smoothWeights` is whatever the caller
passes — recommended range is **3–5** to avoid blurring out the heat
distribution.

### Quantisation

```ts
quantizeWeights(layers, vertexCount, meshId): SkinBinding
dequantizeBinding(binding, boneCount): WeightLayer[]
findIsolatedVertices(layers, vertexCount): ValidationIssue[]
```

Quantisation rule:

1. Walk each vertex, partial-sort the 4 layers with the largest values.
2. Renormalise via `@s2d/math.quantize.quantizeNormalized`
   (largest-remainder).
3. Sort the 4 surviving slots descending — the **dominant bone is
   always slot 0**.
4. If a vertex has zero influence anywhere, fall back to `(boneIdx[0]
   = 0, weight[0] = 255)` so the GPU shader is well-defined.

Inverse: `dequantizeBinding` produces one layer per bone in
`[0, boneCount)`. Out-of-range bone indices in the binding are silently
ignored (the validator flags them separately).

### Validation

```ts
validateBinding(binding, options?): ValidationIssue[]

interface ValidateBindingOptions {
  boneCount?: number;     // omit to skip range-check
  sumTolerance?: number;  // default 0
}
```

Codes:

| Code | Severity | Meaning |
|---|---|---|
| `array-length-mismatch` | error | `boneIndices.length` or `weights.length` ≠ `vertexCount × 4` |
| `bone-index-out-of-range` | error | A non-zero-weight slot references `bi ≥ boneCount` |
| `nan-weight` | error | A slot contains `NaN` (defensive — uint8 can't actually be NaN) |
| `weight-sum-mismatch` | error | Per-vertex weight sum differs from 255 by more than `sumTolerance` |
| `too-many-influences` | error | More than 4 non-zero slots (cannot occur in the canonical layout; preserved for future per-vertex-influence-count extensions) |
| `isolated-vertex` | warning | All four slots have weight 0 — vertex will fall back to bone 0 |

### Shader bridge

```ts
packSkinningVertexAttributes(mesh, binding): SkinnedVertexAttributes

interface SkinnedVertexAttributes {
  posUv:       Uint16Array;   // [posX_f16, posY_f16, u_unorm16, v_unorm16] × N
  boneIdx:     Uint8Array;    // N × 4
  weights:     Uint8Array;    // N × 4 (sum = 255)
  vertexCount: number;
  indices:     Uint16Array;
}

toFloat16(value: number): number   // f32 → u16 bit pattern
fromFloat16(h: number): number     // inverse, for tests
toUnorm16(v: number): number       // [0,1] → u16 (clamped)
fromUnorm16(b: number): number     // inverse
```

The renderer's CONTRACT.md fixes the skinned-vertex layout at **16
bytes / vertex**:

| Offset | Field    | Format    |
|-------:|----------|-----------|
|      0 | position | f16 × 2   |
|      4 | uv       | u16 × 2   |
|      8 | boneIdx  | u8  × 4   |
|     12 | weight   | u8  × 4   |

`packSkinningVertexAttributes` emits the position+uv half together as a
single interleaved `Uint16Array` (8 bytes / vertex), plus the two u8
quads. The renderer concatenates these into its shared vertex buffer at
upload time.

The `toFloat16` helper performs round-to-nearest-ties-to-even IEEE 754
binary16 conversion with explicit handling for subnormals, infinities,
and NaN payloads. Used only at pack time — never per frame.

### Mesh graph

```ts
buildAdjacency(mesh): Adjacency       // = number[][]
getAdjacency(mesh): Adjacency         // memoised by mesh identity
invalidateAdjacency(mesh): void
vertexPosition(mesh, i, out): [number, number]
```

Used by `smoothWeights` and the smooth-mode brush. The cache uses a
`WeakMap` keyed by mesh reference; editors that mutate a mesh in place
(rather than producing a new reference, which is the `@s2d/mesh`
convention) should call `invalidateAdjacency`.

### Bone distance

```ts
distanceToBone(vertex, bone, skeleton): number
distanceToBoneSquared(vx, vy, bone, skeleton): number
closestPointOnBone(vertex, bone, skeleton, out): Float32Array
closestPointOnSegment(px, py, ax, ay, bx, by, out): Float32Array
pointSegmentDistanceSquared(px, py, ax, ay, bx, by): number
segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy): boolean
```

Bones are treated as **world-space line segments** from
`getBoneWorldPosition` (origin) to `getBoneWorldTip` (origin + length
along local +X). Zero-length bones degenerate to point-distance.

---

## 4. Purity & undo

Every editor-facing op returns new state. `WeightLayer` values are
`Float32Array` instances which are *not* structurally shared across
edits — but the runtime cost is bounded by mesh size (≤1024 verts ⇒
≤4 KB per layer), and only the touched layer is replaced per command.

The document layer (`@s2d/document`) is expected to hold a snapshot of
`WeightLayer[]` per attachment and to quantise on save.

---

## 5. Performance

- Auto-weight: O(V × B) where V ≤ 1024 and B ≤ 128 (PLAN budgets) →
  worst case ~130 k Gaussian evaluations. Runs in well under 50 ms even
  on a mid-tier device; editor-time only.
- Brush paint: O(V) per stamp — vertex-radius rejection inside a tight
  inner loop.
- Smoothing: O(V × avgDegree × iterations). Two ping-pong buffers, no
  per-iteration allocation.
- Quantisation: O(V × B) layer scan; partial-sort of the top 4.
- Pack: O(V), one `toFloat16` + two `toUnorm16` per vertex.

No function in this package is intended to run inside the render loop.

---

## 6. Dependencies

- Workspace: `@s2d/math`, `@s2d/mesh`, `@s2d/skeleton`.
- No runtime deps. No browser APIs touched. The package builds and runs
  in Node for tests.

---

## 7. Example

```ts
import {
  autoWeight,
  applyBrush,
  buildAdjacency,
  packSkinningVertexAttributes,
  quantizeWeights,
  dequantizeBinding,
  validateBinding,
} from '@s2d/skinning';

// 1. Initial automatic weighting.
const binding = autoWeight(mesh, skeleton, { meshId: 'torso' });

// 2. User opens the binding for hand-edits → explode into editable layers.
const layers = dequantizeBinding(binding, skeleton.bones.length);

// 3. Paint a brush stamp on bone 3's layer.
const edited = applyBrush(layers[3]!, mesh, { x: 12, y: 7 }, {
  radius: 25,
  falloff: 'gaussian',
  strength: 0.6,
  mode: 'add',
}, buildAdjacency(mesh));
layers[3] = edited;

// 4. Quantise back to GPU form and validate.
const next = quantizeWeights(layers, mesh.vertices.length >>> 2, 'torso');
const issues = validateBinding(next, { boneCount: skeleton.bones.length });
if (issues.some((i) => i.severity === 'error')) {
  throw new Error('skin binding failed validation');
}

// 5. Hand to renderer.
const attribs = packSkinningVertexAttributes(mesh, next);
// renderer.uploadMesh(attribs)…
```

---

## 8. Versioning

Pre-1.0. The `SkinBinding` layout and the f16/u16/u8 vertex format are
load-bearing externals; changes there require coordinated updates to
`@s2d/renderer`, `@s2d/format`, and the runtime (`@s2d/runtime`).
