/**
 * Bone-heat-diffusion auto-weighting (Pinocchio-style, simplified).
 *
 * For each vertex we compute the distance to every bone's world-space line
 * segment, apply a Gaussian falloff `exp(-d² / σ²)`, then renormalise the
 * top-4 bones so the influences sum to one. The result is quantised to a
 * `SkinBinding` (uint8 weights, sum-to-255).
 *
 * `σ` is derived from the mesh AABB diagonal scaled by `options.sigmaScale`
 * (default `0.25` — empirically a good starting point for tightly-packed
 * 2D rigs; the editor exposes this as a slider).
 *
 * The optional visibility pass skips bones whose line-of-sight to a vertex
 * is blocked by a user constraint edge (`MeshEditState.constraints`). This
 * approximates Pinocchio's mesh-traversal occlusion check without paying
 * for a full diffusion solve.
 */

import type { Mesh, MeshEditState } from '@s2d/mesh';
import type { Skeleton } from '@s2d/skeleton';
import { getBoneWorldPosition, getBoneWorldTip } from '@s2d/skeleton';

import {
  pointSegmentDistanceSquared,
  segmentsIntersect,
} from './bone-distance.js';
import { quantizeWeights } from './quantize.js';
import type { SkinBinding, WeightLayer } from './types.js';

export interface AutoWeightOptions {
  /** Stable mesh identifier copied into the resulting `SkinBinding`. */
  meshId: string;
  /**
   * Heat falloff scale, multiplied by the mesh's AABB diagonal to derive
   * σ. Larger values produce smoother (more "blendy") weights.
   * @default 0.25
   */
  sigmaScale?: number;
  /**
   * If true and `editState` is supplied, skip bones whose segment to the
   * vertex is blocked by a user constraint edge. Cheaper than a full
   * geodesic check; sufficient for v1.
   * @default false
   */
  occlusionCheck?: boolean;
  /**
   * Optional edit state (only needed when `occlusionCheck` is true) — its
   * `constraints` are used as occluders.
   */
  editState?: MeshEditState;
  /**
   * Restrict auto-weighting to a subset of bones (e.g. a "skinning rig").
   * Bones not in the list contribute zero weight everywhere. Defaults to
   * every bone in the skeleton.
   */
  boneSubset?: readonly number[];
}

/**
 * Compute auto-weights for `mesh` against `skeleton`.
 *
 * Editor-time only. Runtime never recomputes weights; the renderer reads
 * the quantised binding straight from the binary scene file.
 */
export function autoWeight(
  mesh: Mesh,
  skeleton: Skeleton,
  options: AutoWeightOptions,
): SkinBinding {
  const sigmaScale = options.sigmaScale ?? 0.25;
  const occlusionCheck = options.occlusionCheck === true;
  const boneList = options.boneSubset ?? defaultBoneSubset(skeleton);
  const layers = computeWeightLayers(mesh, skeleton, boneList, {
    sigmaScale,
    occlusionCheck,
    ...(options.editState ? { editState: options.editState } : {}),
  });
  return quantizeWeights(layers, mesh.vertices.length >>> 2, options.meshId);
}

/**
 * Underlying float-weight computation. Exposed for the editor "preview
 * before quantising" path and for tests.
 *
 * Returns one `WeightLayer` per bone in `boneList`, in input order.
 */
export function computeWeightLayers(
  mesh: Mesh,
  skeleton: Skeleton,
  boneList: readonly number[],
  opts: {
    sigmaScale: number;
    occlusionCheck: boolean;
    editState?: MeshEditState;
  },
): WeightLayer[] {
  const vertexCount = mesh.vertices.length >>> 2;
  const sigma = Math.max(meshAabbDiagonal(mesh) * opts.sigmaScale, 1e-6);
  const sigmaSq = sigma * sigma;

  // One WeightLayer per requested bone; values default to 0.
  const layers: WeightLayer[] = boneList.map((b) => ({
    boneIndex: b,
    values: new Float32Array(vertexCount),
  }));

  // Pre-fetch bone endpoints once into a flat slab for the inner loop.
  const boneOrigins = new Float32Array(boneList.length * 2);
  const boneTips = new Float32Array(boneList.length * 2);
  const scratchA = new Float32Array(2);
  const scratchB = new Float32Array(2);
  for (let i = 0; i < boneList.length; i++) {
    getBoneWorldPosition(skeleton, boneList[i]!, scratchA);
    getBoneWorldTip(skeleton, boneList[i]!, scratchB);
    boneOrigins[i * 2] = scratchA[0]!;
    boneOrigins[i * 2 + 1] = scratchA[1]!;
    boneTips[i * 2] = scratchB[0]!;
    boneTips[i * 2 + 1] = scratchB[1]!;
  }

  // Constraint edges (occluders) — only collected if visibility is on.
  const occluders = opts.occlusionCheck && opts.editState
    ? collectOccluderSegments(opts.editState)
    : null;

  for (let v = 0; v < vertexCount; v++) {
    const vx = mesh.vertices[v * 4]!;
    const vy = mesh.vertices[v * 4 + 1]!;
    for (let bi = 0; bi < boneList.length; bi++) {
      const ox = boneOrigins[bi * 2]!;
      const oy = boneOrigins[bi * 2 + 1]!;
      const tx = boneTips[bi * 2]!;
      const ty = boneTips[bi * 2 + 1]!;
      if (occluders && isOccluded(vx, vy, ox, oy, tx, ty, occluders)) {
        continue;
      }
      const dsq = pointSegmentDistanceSquared(vx, vy, ox, oy, tx, ty);
      const w = Math.exp(-dsq / sigmaSq);
      // Below this floor the weight rounds away in quantisation anyway —
      // dropping it now keeps the top-4 picker honest.
      if (w > 1e-6) {
        layers[bi]!.values[v] = w;
      }
    }
    // No per-vertex renormalisation here — `quantizeWeights` picks the
    // top-4 across all bones and renormalises during quantisation. That
    // avoids re-normalising twice (once over all bones, once over top-4).
  }

  return layers;
}

/** All bone indices, in topological order — used when `boneSubset` is omitted. */
function defaultBoneSubset(skeleton: Skeleton): number[] {
  const out = new Array<number>(skeleton.bones.length);
  for (let i = 0; i < skeleton.bones.length; i++) out[i] = i;
  return out;
}

/**
 * Diagonal length of the mesh AABB (positions only) — used to derive
 * the heat-diffusion σ. Falls back to `1` for degenerate empty meshes.
 */
function meshAabbDiagonal(mesh: Mesh): number {
  const n = mesh.vertices.length >>> 2;
  if (n === 0) return 1;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = mesh.vertices[i * 4]!;
    const y = mesh.vertices[i * 4 + 1]!;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const dx = maxX - minX;
  const dy = maxY - minY;
  const diag = Math.sqrt(dx * dx + dy * dy);
  return diag > 0 ? diag : 1;
}

/**
 * Collect constraint-edge endpoints from `editState` into a flat
 * `Float32Array` of `[x0, y0, x1, y1] × N`. Used as occluder segments.
 */
function collectOccluderSegments(editState: MeshEditState): Float32Array {
  const idToVertex = new Map<number, { x: number; y: number }>();
  for (const v of editState.vertices) idToVertex.set(v.id, v.pos);
  const out = new Float32Array(editState.constraints.length * 4);
  let w = 0;
  for (const e of editState.constraints) {
    const a = idToVertex.get(e.a);
    const b = idToVertex.get(e.b);
    if (!a || !b) continue;
    out[w++] = a.x;
    out[w++] = a.y;
    out[w++] = b.x;
    out[w++] = b.y;
  }
  return out.subarray(0, w);
}

/**
 * Visibility test: does any occluder segment cross the chord from
 * `(vx, vy)` to the closest point on `(bone origin → bone tip)`?
 *
 * Approximation: rather than test against the entire bone segment, we
 * test the chord between the vertex and the closest point on the bone.
 * Crossing that chord is a strong signal of occlusion for a 2D rig.
 */
function isOccluded(
  vx: number,
  vy: number,
  ox: number,
  oy: number,
  tx: number,
  ty: number,
  occluders: Float32Array,
): boolean {
  const dx = tx - ox;
  const dy = ty - oy;
  const lenSq = dx * dx + dy * dy;
  let cx: number;
  let cy: number;
  if (lenSq < 1e-20) {
    cx = ox;
    cy = oy;
  } else {
    let t = ((vx - ox) * dx + (vy - oy) * dy) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    cx = ox + t * dx;
    cy = oy + t * dy;
  }
  for (let i = 0; i + 3 < occluders.length; i += 4) {
    const ex0 = occluders[i]!;
    const ey0 = occluders[i + 1]!;
    const ex1 = occluders[i + 2]!;
    const ey1 = occluders[i + 3]!;
    if (segmentsIntersect(vx, vy, cx, cy, ex0, ey0, ex1, ey1)) return true;
  }
  return false;
}
