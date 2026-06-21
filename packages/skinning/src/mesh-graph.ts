/**
 * Vertex adjacency graph built from a `Mesh`'s triangle index buffer.
 *
 * Used by:
 *   - `smoothWeights` (Laplacian over the mesh graph)
 *   - `autoWeight` line-of-sight checks
 *   - any future per-vertex diffusion operation
 *
 * The graph is undirected and de-duplicated: each neighbour appears at
 * most once per source vertex.
 */

import type { Mesh } from '@s2d/mesh';

/** `neighbours[i]` is the list of distinct vertex indices adjacent to `i`. */
export type Adjacency = number[][];

/**
 * Build a per-vertex adjacency list from triangle indices. O(T) time,
 * O(N + E) memory. The mesh budget is ≤1024 vertices (PLAN §0) so this is
 * cheap; result is cacheable by `WeakMap` if a caller wants to reuse it.
 */
export function buildAdjacency(mesh: Mesh): Adjacency {
  const vertexCount = mesh.vertices.length >>> 2; // 4 floats per vertex
  const neighbours: number[][] = new Array(vertexCount);
  // Track membership per vertex with a small Set to dedupe; clear lazily.
  const seen: Set<number>[] = new Array(vertexCount);
  for (let i = 0; i < vertexCount; i++) {
    neighbours[i] = [];
    seen[i] = new Set<number>();
  }
  const idx = mesh.indices;
  const triCount = (idx.length / 3) | 0;
  for (let t = 0; t < triCount; t++) {
    const a = idx[t * 3]! | 0;
    const b = idx[t * 3 + 1]! | 0;
    const c = idx[t * 3 + 2]! | 0;
    addEdge(neighbours, seen, a, b);
    addEdge(neighbours, seen, b, c);
    addEdge(neighbours, seen, c, a);
  }
  return neighbours;
}

function addEdge(adj: number[][], seen: Set<number>[], a: number, b: number): void {
  if (a === b) return;
  const sa = seen[a]!;
  if (!sa.has(b)) {
    sa.add(b);
    adj[a]!.push(b);
  }
  const sb = seen[b]!;
  if (!sb.has(a)) {
    sb.add(a);
    adj[b]!.push(a);
  }
}

/**
 * Per-mesh adjacency cache. Keyed by mesh reference (identity); editor
 * tools can drop the entry on mesh re-pack to avoid stale neighbours.
 */
const cache = new WeakMap<Mesh, Adjacency>();

/** Memoised accessor — returns the cached adjacency for `mesh` (build on miss). */
export function getAdjacency(mesh: Mesh): Adjacency {
  let adj = cache.get(mesh);
  if (!adj) {
    adj = buildAdjacency(mesh);
    cache.set(mesh, adj);
  }
  return adj;
}

/** Drop the adjacency cache entry for `mesh`. Called by editor on mesh edit. */
export function invalidateAdjacency(mesh: Mesh): void {
  cache.delete(mesh);
}

/** Read the (x, y) position of vertex `i` from a mesh's interleaved buffer. */
export function vertexPosition(mesh: Mesh, i: number, out: [number, number]): [number, number] {
  out[0] = mesh.vertices[i * 4]!;
  out[1] = mesh.vertices[i * 4 + 1]!;
  return out;
}
