/**
 * Bidirectional conversion between `MeshEditState` (editor) and `Mesh`
 * (runtime / GPU-ready interleaved buffer).
 *
 * Wire layout:
 *   vertices: Float32Array, 4 floats per vertex (x, y, u, v)
 *   indices:  Uint16Array,  3 indices per triangle
 *
 * Triangles are recovered from the edit state by running
 * `constrainedDelaunay` once at pack time. Constraint edges are stored
 * separately in the project file (.s2dproj) so the editor can re-pack
 * without losing them.
 */

import type { Mesh, MeshEditState, UVRect, Vertex } from './types.js';
import { constrainedDelaunay } from './triangulate.js';
import { fixWindingOrder } from './validate.js';

/** Serialize an edit state to a runtime Mesh. */
export function packMesh(
  state: MeshEditState,
  opts?: {
    boneIndices?: Uint8Array;
    weights?: Uint8Array;
    uvRect?: UVRect;
  },
): Mesh {
  const N = state.vertices.length;
  const vertices = new Float32Array(N * 4);
  const idToIdx = new Map<number, number>();
  for (let i = 0; i < N; i++) {
    const v = state.vertices[i]!;
    idToIdx.set(v.id, i);
    vertices[i * 4] = v.pos.x;
    vertices[i * 4 + 1] = v.pos.y;
    vertices[i * 4 + 2] = v.uv.x;
    vertices[i * 4 + 3] = v.uv.y;
  }

  const points = state.vertices.map((v) => v.pos);
  const cInput = state.constraints
    .map((e) => {
      const a = idToIdx.get(e.a);
      const b = idToIdx.get(e.b);
      return a !== undefined && b !== undefined ? { a, b } : null;
    })
    .filter((x): x is { a: number; b: number } => x !== null);
  const tris = constrainedDelaunay(points, cInput);
  // Mesh budget: max 1024 vertices ⇒ Uint16Array is sufficient.
  const indices = new Uint16Array(tris.length);
  for (let i = 0; i < tris.length; i++) indices[i] = tris[i]!;

  const mesh: Mesh = { vertices, indices };
  if (opts?.boneIndices) mesh.boneIndices = opts.boneIndices;
  if (opts?.weights) mesh.weights = opts.weights;
  if (opts?.uvRect) mesh.uvRect = opts.uvRect;
  return fixWindingOrder(mesh);
}

/**
 * Inverse: rebuild an edit state from a runtime Mesh. Vertex IDs are assigned
 * sequentially (1, 2, …); the resulting state therefore lacks the original
 * ID lineage and is suitable for *import* but not for round-tripping commands
 * across an undo boundary.
 */
export function unpackMesh(mesh: Mesh): MeshEditState {
  const N = mesh.vertices.length / 4;
  const vertices: Vertex[] = [];
  for (let i = 0; i < N; i++) {
    vertices.push({
      id: i + 1,
      pos: { x: mesh.vertices[i * 4]!, y: mesh.vertices[i * 4 + 1]! },
      uv: { x: mesh.vertices[i * 4 + 2]!, y: mesh.vertices[i * 4 + 3]! },
    });
  }

  // Reconstruct edges from triangles (no constraints — unknown from runtime data).
  const seen = new Set<string>();
  const edges = [];
  let eid = 1;
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const a = mesh.indices[i]! + 1;
    const b = mesh.indices[i + 1]! + 1;
    const c = mesh.indices[i + 2]! + 1;
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const k = u < v ? `${u}_${v}` : `${v}_${u}`;
      if (!seen.has(k)) {
        seen.add(k);
        edges.push({ id: eid++, a: u, b: v });
      }
    }
  }

  return {
    vertices,
    edges,
    constraints: [],
    nextVertexId: N + 1,
    nextEdgeId: eid,
  };
}

/**
 * Concatenate `vertices` + `indices` of several meshes into one large buffer.
 * Used by the export pipeline to upload all meshes for a skeleton in one go.
 */
export function packAtlas(meshes: Mesh[]): {
  vertices: Float32Array;
  indices: Uint16Array;
  vertexOffsets: number[];
  indexOffsets: number[];
} {
  let totalV = 0;
  let totalI = 0;
  for (const m of meshes) {
    totalV += m.vertices.length;
    totalI += m.indices.length;
  }
  const V = new Float32Array(totalV);
  const I = new Uint16Array(totalI);
  const vOff: number[] = [];
  const iOff: number[] = [];
  let vp = 0;
  let ip = 0;
  let baseVertex = 0;
  for (const m of meshes) {
    vOff.push(vp);
    iOff.push(ip);
    V.set(m.vertices, vp);
    // Indices need to be re-based to the global vertex offset.
    for (let i = 0; i < m.indices.length; i++) {
      I[ip + i] = m.indices[i]! + baseVertex;
    }
    vp += m.vertices.length;
    ip += m.indices.length;
    baseVertex += m.vertices.length / 4;
  }
  return { vertices: V, indices: I, vertexOffsets: vOff, indexOffsets: iOff };
}
