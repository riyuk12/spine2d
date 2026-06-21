/**
 * Core mesh data types — runtime + editor representations.
 *
 * The runtime `Mesh` is GPU-ready: interleaved (x, y, u, v) vertices and a flat
 * index buffer. The editor-side `MeshEditState` keeps richer per-vertex data
 * (stable IDs, separate edge / constraint lists) so commands can target
 * specific vertices even as the topology mutates.
 */

/** A rectangle in atlas UV space. Coordinates are normalized [0, 1]. */
export interface UVRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Runtime mesh — interleaved [x, y, u, v] vertex buffer for direct GPU upload.
 *
 *  - `vertices.length === N * 4`
 *  - `indices.length === T * 3` (triangle list)
 *  - `boneIndices.length === N * 4` (4 bones per vertex), optional for unskinned
 *  - `weights.length === N * 4` quantized 0–255, sums to 255 per vertex
 *  - `uvRect` is the source attachment region in the atlas (informational)
 */
export interface Mesh {
  vertices: Float32Array;
  indices: Uint16Array;
  boneIndices?: Uint8Array;
  weights?: Uint8Array;
  uvRect?: UVRect;
}

/** A 2D point (position) — used for outlines, sample sites, etc. */
export interface Point2 {
  x: number;
  y: number;
}

/** Editor-side vertex with stable ID and decoupled position / UV. */
export interface Vertex {
  /** Stable ID assigned at creation; never reused inside a single state lineage. */
  id: number;
  /** Position in mesh-local space. */
  pos: Point2;
  /** Texture coordinate, normalized [0, 1] against the attachment UV rect. */
  uv: Point2;
}

/** Undirected edge between two vertex IDs. */
export interface Edge {
  id: number;
  /** Endpoint vertex IDs. Order is irrelevant for geometry but stored as written. */
  a: number;
  b: number;
}

/**
 * Editor-side mesh representation.
 *
 *  - `vertices` — all editable vertices keyed by stable ID
 *  - `edges` — *all* triangle edges (Delaunay output) — derived but cached
 *  - `constraints` — user-inserted edges that triangulation must respect
 *    (constrained Delaunay treats these as non-flippable)
 */
export interface MeshEditState {
  vertices: Vertex[];
  edges: Edge[];
  constraints: Edge[];
  /** Monotonically increasing next-vertex-ID counter. */
  nextVertexId: number;
  /** Monotonically increasing next-edge-ID counter. */
  nextEdgeId: number;
}

/** A polygon outline; `holes` are inner rings to be subtracted (CCW outer, CW inner is fine — see earcut). */
export interface PolygonWithHoles {
  outer: Point2[];
  holes: Point2[][];
}

/** Source pixel buffer for outline tracing (compatible with `ImageData`). */
export interface AlphaImage {
  width: number;
  height: number;
  /** RGBA byte stride; length === width * height * 4. */
  data: Uint8Array | Uint8ClampedArray;
}
