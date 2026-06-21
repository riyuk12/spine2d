/**
 * Pure weight-painting operations.
 *
 * Every function returns a new `WeightLayer` — the editor's undo stack
 * keeps references to old states cheaply (the underlying `Float32Array`
 * is replaced wholesale, but layers that don't change are shared).
 */

import type { Mesh } from '@s2d/mesh';

import type { Adjacency } from './mesh-graph.js';
import type { PaintBrush, WeightLayer } from './types.js';

/**
 * Apply a single brush stamp at `center` (world space) to `layer`.
 *
 * Pure: returns a new layer (or the input layer unchanged if nothing fell
 * within the brush radius). Vertex positions are read from the mesh's
 * interleaved buffer.
 *
 * For `mode = 'smooth'` the smoothing kernel needs the mesh adjacency; if
 * `adjacency` is omitted in smooth mode the function falls back to
 * `replace` semantics (the editor should always pass adjacency for smooth).
 */
export function applyBrush(
  layer: WeightLayer,
  mesh: Mesh,
  center: { x: number; y: number },
  brush: PaintBrush,
  adjacency?: Adjacency,
): WeightLayer {
  const vertexCount = mesh.vertices.length >>> 2;
  if (layer.values.length !== vertexCount) {
    throw new Error(
      `[skinning] applyBrush: layer size ${layer.values.length} != mesh vertex count ${vertexCount}`,
    );
  }

  const r = brush.radius;
  if (!(r > 0)) return layer;
  const rSq = r * r;

  // Lazily allocate the next-state buffer only if something actually changes.
  let next: Float32Array | null = null;

  for (let v = 0; v < vertexCount; v++) {
    const dx = mesh.vertices[v * 4]! - center.x;
    const dy = mesh.vertices[v * 4 + 1]! - center.y;
    const dSq = dx * dx + dy * dy;
    if (dSq > rSq) continue;

    const t = Math.sqrt(dSq) / r; // [0, 1]
    const k = falloffWeight(brush.falloff, t) * brush.strength;
    if (k <= 0 && brush.mode !== 'replace') continue;

    if (next === null) next = new Float32Array(layer.values);

    const current = layer.values[v]!;
    const updated = composeBrush(brush.mode, current, k, layer, adjacency, v);
    if (updated !== current) {
      next[v] = clamp01(updated);
    }
  }

  if (next === null) return layer;
  return { boneIndex: layer.boneIndex, values: next };
}

/**
 * Iterative Laplacian smoothing of a single weight layer over the mesh
 * graph. Each iteration replaces every vertex's value with the average of
 * itself and its neighbours (umbrella operator), which produces a stable,
 * area-preserving blur — small iteration counts (3–5) are the sweet spot
 * for weight painting.
 *
 * Pure: returns a new layer; the input is untouched.
 *
 * For best results the caller should pass the cached `Adjacency` from
 * `mesh-graph.getAdjacency(mesh)`.
 */
export function smoothWeights(
  layer: WeightLayer,
  vertexCount: number,
  neighbors: Adjacency,
  iterations: number,
): WeightLayer {
  if (iterations <= 0) return layer;
  if (layer.values.length !== vertexCount) {
    throw new Error(
      `[skinning] smoothWeights: layer size ${layer.values.length} != ${vertexCount}`,
    );
  }
  let read = new Float32Array(layer.values);
  let write = new Float32Array(vertexCount);
  for (let it = 0; it < iterations; it++) {
    for (let v = 0; v < vertexCount; v++) {
      const ns = neighbors[v];
      if (!ns || ns.length === 0) {
        write[v] = read[v]!;
        continue;
      }
      let sum = read[v]!;
      for (let k = 0; k < ns.length; k++) sum += read[ns[k]!]!;
      write[v] = sum / (ns.length + 1);
    }
    // Swap roles for the next iteration.
    const tmp = read;
    read = write;
    write = tmp;
  }
  // After the final swap, `read` is the most recent buffer.
  return { boneIndex: layer.boneIndex, values: read };
}

function composeBrush(
  mode: PaintBrush['mode'],
  current: number,
  k: number,
  layer: WeightLayer,
  adjacency: Adjacency | undefined,
  v: number,
): number {
  switch (mode) {
    case 'add':
      return current + k;
    case 'subtract':
      return current - k;
    case 'replace':
      // Lerp toward the target value (= brush strength absorbed into k).
      return current * (1 - k) + k;
    case 'smooth': {
      if (!adjacency) return current; // see applyBrush JSDoc
      const ns = adjacency[v];
      if (!ns || ns.length === 0) return current;
      let sum = current;
      for (let i = 0; i < ns.length; i++) sum += layer.values[ns[i]!]!;
      const avg = sum / (ns.length + 1);
      return current * (1 - k) + avg * k;
    }
  }
}

function falloffWeight(curve: PaintBrush['falloff'], t: number): number {
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  switch (curve) {
    case 'gaussian':
      // exp(-3) ≈ 0.05 at t=1 — soft edge, useful authoring default.
      return Math.exp(-3 * t * t);
    case 'linear':
      return 1 - t;
    case 'constant':
      return 1;
  }
}

function clamp01(v: number): number {
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}
