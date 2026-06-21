/**
 * Pure mesh-edge extraction for the wireframe overlay.
 *
 * Given a flat triangle-index buffer (length is a multiple of 3), produce the
 * de-duplicated set of edges that make up the mesh wireframe. Each edge is
 * canonicalised so that `(a, b)` and `(b, a)` collapse to a single entry —
 * shared edges between two triangles are reported once, not twice.
 *
 * Kept side-effect free so it can be unit-tested in isolation and reused by
 * `SkinnedRenderer` without dragging the React tree in.
 */

export interface MeshEdge {
  /** Smaller vertex index of the edge. */
  a: number;
  /** Larger vertex index of the edge. */
  b: number;
}

/**
 * Extract unique undirected edges from a triangle index buffer.
 *
 * - Trailing indices that don't complete a triangle (length % 3 !== 0) are
 *   ignored.
 * - Degenerate triangles (two or more indices equal) contribute only their
 *   non-degenerate edges, if any.
 * - Output order is the order in which each unique edge was first observed
 *   while scanning the input triangles — stable and deterministic.
 */
export function extractMeshEdges(indices: readonly number[]): MeshEdge[] {
  const seen = new Set<number>();
  const out: MeshEdge[] = [];
  const triCount = Math.floor(indices.length / 3);

  const pushEdge = (i0: number, i1: number): void => {
    if (i0 === i1) return;
    const a = i0 < i1 ? i0 : i1;
    const b = i0 < i1 ? i1 : i0;
    // Pack (a, b) into a single number for the dedupe set. Vertex indices in
    // a mesh are well under 2^26, so this is safe and avoids string-keying.
    const key = a * 0x4000000 + b;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ a, b });
  };

  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3];
    const i1 = indices[t * 3 + 1];
    const i2 = indices[t * 3 + 2];
    if (i0 === undefined || i1 === undefined || i2 === undefined) continue;
    pushEdge(i0, i1);
    pushEdge(i1, i2);
    pushEdge(i0, i2);
  }

  return out;
}
