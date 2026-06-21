# `@s2d/mesh` — Contract

Authoring + runtime mesh data for the spine2d motion-graphics editor.
See `PLAN.md` §6 for the design rationale.

## Public surface

All exports come from the package root:

```ts
import { /* … */ } from '@s2d/mesh';
```

### Types

| Type | Purpose |
|---|---|
| `Mesh` | Runtime, GPU-ready: interleaved `Float32Array [x, y, u, v]·N` + `Uint16Array` indices, optional bone indices + uint8 weights, optional source `uvRect`. |
| `MeshEditState` | Editor representation: `Vertex[]` with stable IDs, derived `Edge[]`, user-imposed `Edge[]` constraints. |
| `Vertex` | `{ id, pos: {x,y}, uv: {x,y} }` — IDs are never reused in a single state lineage. |
| `Edge` | `{ id, a, b }` undirected vertex-ID pair. |
| `DeformTrack` | Sparse per-vertex offset animation (`vertexIndices` + `keyframeTimes` + `Int16Array` packed deltas). |
| `OffsetBounds`, `QuantizedOffsets` | Quantisation envelope and packed payload. |
| `AlphaImage`, `Point2`, `PolygonWithHoles`, `UVRect` | Geometry helpers. |

### Auto-mesh

| Function | Notes |
|---|---|
| `traceAlphaOutline(image, threshold = 16)` | Moore-neighbor 8-connected tracer; returns one polygon per connected component (outer + holes both come back as polygons). |
| `simplifyPolygon(points, tolerance)` | Douglas-Peucker; perpendicular-distance metric. |
| `poissonDiskSample(minX, minY, maxX, maxY, radius, k=30, seed)` | Bridson; deterministic given seed. |
| `pointInPolygon(p, poly)` | Even-odd ray cast. |
| `autoMesh(outline, density)` | Boundary + interior Poisson samples, Delaunay, centroid-clipped to outline. Returns `Mesh` with bbox-normalised UVs and `uvRect` set to the source bbox. |

### Triangulation

| Function | Notes |
|---|---|
| `delaunayTriangulate(points)` | Wraps `delaunator`. Returns flat `Uint32Array` triangle list. |
| `constrainedDelaunay(points, edges)` | Inserts each constraint by removing crossing triangles, fanning the resulting polygon, then flipping non-constrained edges back toward Delaunay. **Limitations:** assumes general position; no Steiner points; best-effort flip pass capped at 64 iterations. Suitable for editor meshes ≤1024 vertices (project budget). |
| `earcutTriangulate(polyWithHoles)` | Wraps `earcut` for hole-aware triangulation (SVG paths). |

### Editor ops (all return new state)

| Function | Notes |
|---|---|
| `emptyState()` | Initial state with `nextVertexId = nextEdgeId = 1`. |
| `addVertex(state, pos, uv?)` | Allocates a fresh ID; re-triangulates. |
| `removeVertex(state, id)` | Drops touching edges + constraints; re-triangulates. |
| `moveVertex(state, id, pos)` | Re-triangulates because Delaunay-ness depends on position. |
| `insertEdge(state, a, b)` | Adds a constraint edge; idempotent. |
| `splitEdge(state, edgeId, t)` | Inserts a new vertex on the edge at parameter `t ∈ [0,1]`; if the edge was a constraint, the two halves remain constraints. |

All ops are pure; reference identity changes iff something actually changed.

### Validation

| Function | Returns |
|---|---|
| `findDegenerateTriangles(mesh, epsArea=1e-6)` | Triangle indices with area below `epsArea`. |
| `findSelfIntersections(mesh)` | Pairs `[edgeI, edgeJ]` (encoded as `tri*3+edge`) whose segments properly cross. O((3T)²) — validation-time only. |
| `checkWindingOrder(mesh)` | Triangle indices that are not CCW. |
| `fixWindingOrder(mesh)` | Returns a new mesh with offenders' last two indices swapped. |

### Deform

| Function | Notes |
|---|---|
| `applyDeform(rest, track, time, out?)` | Copies rest → out, LERPs offsets at `time`, applies to listed vertex indices only. Clamps before first / after last keyframe. UVs untouched. Allocates iff `out` is omitted. |
| `applyDeformToMesh(mesh, track, time, out?)` | Convenience wrapper. |
| `buildDeformTrack(meshId, frames, opts?)` | Editor/test convenience: builds a sparse track from `Array<{time, Map<vertexIdx, [dx,dy]>}>`. |

### Quantisation

| Function | Notes |
|---|---|
| `computeOffsetBounds(values)` | Per-axis max-abs over `[dx, dy]·N`. |
| `quantizeOffsets(values, bounds?)` | Float → int16 using `INT16_MAX / bound` scale. |
| `dequantizeOffsets(q, out?)` | Inverse. |
| `dequantizePair(qx, qy, bounds)` | Single-pair variant for hot paths. |
| `offsetScale(bounds)` | Pre-computed per-axis scale to avoid the divide at sample time. |

### Serialization

| Function | Notes |
|---|---|
| `packMesh(state, { boneIndices?, weights?, uvRect? })` | Runs CDT, writes interleaved `[x,y,u,v]·N`, fixes winding. Output is GPU-ready. |
| `unpackMesh(mesh)` | Rebuilds an edit state with fresh IDs (constraints lost — store them separately in `.s2dproj`). |
| `packAtlas(meshes)` | Concatenates many meshes into one buffer pair + offset tables for a single GPU upload. |

## Invariants

- Mesh budget per project: **≤1024 vertices** (matches PLAN §0). Hence
  `Uint16Array` indices are always sufficient; we still use `Uint32Array`
  internally during triangulation to interoperate with `delaunator`.
- Editor ops are pure: callers may safely keep references to old states as
  undo snapshots; new states share unchanged sub-arrays where possible.
- Constraint edges survive re-triangulation by virtue of CDT; their IDs are
  preserved across `addVertex` / `moveVertex` operations.
- Deform tracks store deltas relative to rest pose only; UVs are never
  animated.

## Dependencies

- Workspace: `@s2d/math` (workspace:*)
- Runtime: `delaunator`, `earcut`

## Example

```ts
import { autoMesh, packMesh, applyDeformToMesh, buildDeformTrack } from '@s2d/mesh';

const outline = traceAlphaOutline(image)[0];
const mesh = autoMesh(outline, 8 /* px spacing */);

const track = buildDeformTrack('flag', [
  { time: 0,    offsets: new Map([[7, [0, 0]]]) },
  { time: 1000, offsets: new Map([[7, [3, -2]]]) },
]);

const animated = applyDeformToMesh(mesh, track, 500);
// → upload `animated` as the vertex buffer this frame.
```
