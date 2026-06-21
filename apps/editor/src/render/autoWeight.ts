/**
 * autoWeight — compute per-vertex bone weights for a document-shape mesh,
 * adapting the I/O of `@s2d/skinning.autoWeight` to the editor's data model.
 *
 * `@s2d/skinning` consumes a runtime `Mesh` (interleaved [x,y,u,v]) and a
 * `@s2d/skeleton.Skeleton` (flat topo-sorted array of bones). Document data
 * uses ID-keyed records and string bone IDs, so we build minimal compatible
 * objects, run the heat-diffusion solve, and translate `SkinBinding` (uint8
 * boneIndex + uint8 weight, sum-to-255) back to `VertexWeights[]` with
 * float weights summing to 1 and string bone IDs.
 *
 * Fast path: a single-bone skeleton returns `[{ boneIds: [root], weights: [1] }]`
 * for every vertex without invoking the solver.
 */

import {
  WEIGHT_UNORM_MAX,
  autoWeight as skinningAutoWeight,
  type AutoWeightOptions as SkinningAutoWeightOptions,
} from '@s2d/skinning';
import type { Mesh as RuntimeMesh } from '@s2d/mesh';
import { createSkeleton, type BoneDesc, type Skeleton } from '@s2d/skeleton';
import type { Id, VertexWeights } from '@s2d/document';

/**
 * Minimal bone runtime input — position + length + parent are enough for
 * `@s2d/skinning` (it consumes the bone's world segment via
 * `getBoneWorldPosition`/`getBoneWorldTip`, which derive from `bindLocal`).
 */
export interface AutoWeightBone {
  id: Id;
  parentId: Id | null;
  /** Bone-local TRS, in the same convention as `BoneDoc.bind`. */
  position: readonly [number, number];
  rotation: number;
  scale: readonly [number, number];
  length: number;
}

export interface AutoWeightOptions {
  /** Heat-diffusion falloff scale. Forwarded to `@s2d/skinning.autoWeight`. */
  falloff?: number;
  /** Stable mesh ID for the resulting SkinBinding (debug-only). */
  meshId?: string;
}

export interface AutoWeightInputMesh {
  vertices: number[];
  indices: number[];
}

/** Build a [a,b,c,d,tx,ty] affine from local TRS, column-major (see @s2d/skeleton). */
function trsToMat3(
  position: readonly [number, number],
  rotation: number,
  scale: readonly [number, number],
): Float32Array {
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  const sx = scale[0];
  const sy = scale[1];
  const m = new Float32Array(6);
  m[0] = c * sx;
  m[1] = s * sx;
  m[2] = -s * sy;
  m[3] = c * sy;
  m[4] = position[0];
  m[5] = position[1];
  return m;
}

/**
 * Convert the editor's `AutoWeightBone[]` into a `Skeleton` from
 * `@s2d/skeleton`. We also return the bone-ID → final-index map so we can
 * resolve `SkinBinding.boneIndices` back to document bone IDs.
 */
function buildSkeleton(bones: readonly AutoWeightBone[]): {
  skeleton: Skeleton;
  idByIndex: Id[];
} {
  // `createSkeleton` accepts parent-by-name. Use bone IDs as names for
  // uniqueness; the final index assignment is exposed via `Skeleton.bones[i].name`.
  const descs: BoneDesc[] = bones.map((b) => ({
    name: b.id,
    parent: b.parentId,
    length: b.length,
    bindLocal: trsToMat3(b.position, b.rotation, b.scale),
  }));
  const skeleton = createSkeleton(descs);
  const idByIndex: Id[] = skeleton.bones.map((b) => b.name);
  return { skeleton, idByIndex };
}

/**
 * Wrap a document mesh into the interleaved [x,y,u,v] Float32Array format
 * `@s2d/skinning.autoWeight` expects. UVs aren't used by the solver, so we
 * pass zeros — only positions matter for the distance computation.
 */
function buildRuntimeMesh(mesh: AutoWeightInputMesh): RuntimeMesh {
  const n = mesh.vertices.length >>> 1;
  const verts = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    verts[i * 4] = mesh.vertices[i * 2] ?? 0;
    verts[i * 4 + 1] = mesh.vertices[i * 2 + 1] ?? 0;
    // u,v left at 0.
  }
  const idx = new Uint16Array(mesh.indices.length);
  for (let i = 0; i < mesh.indices.length; i++) idx[i] = mesh.indices[i] ?? 0;
  return { vertices: verts, indices: idx };
}

/**
 * Public entry point — produce one `VertexWeights` per vertex.
 *
 * If only one bone exists, every vertex is bound 100% to it (no solve).
 * Otherwise we delegate to `@s2d/skinning.autoWeight` and unpack the
 * resulting `SkinBinding`.
 */
export function autoWeight(
  mesh: AutoWeightInputMesh,
  bones: readonly AutoWeightBone[],
  options: AutoWeightOptions = {},
): VertexWeights[] {
  const vertexCount = mesh.vertices.length >>> 1;
  if (vertexCount === 0) return [];
  if (bones.length === 0) {
    // No skeleton at all — emit empty weight slots.
    return Array.from({ length: vertexCount }, () => ({ boneIds: [], weights: [] }));
  }
  if (bones.length === 1) {
    const id = bones[0]!.id;
    return Array.from({ length: vertexCount }, () => ({
      boneIds: [id],
      weights: [1],
    }));
  }

  const { skeleton, idByIndex } = buildSkeleton(bones);
  const runtimeMesh = buildRuntimeMesh(mesh);
  const skinningOpts: SkinningAutoWeightOptions = {
    meshId: options.meshId ?? 'auto',
    ...(options.falloff !== undefined ? { sigmaScale: options.falloff } : {}),
  };
  const binding = skinningAutoWeight(runtimeMesh, skeleton, skinningOpts);

  return unpackBinding(binding.boneIndices, binding.weights, vertexCount, idByIndex);
}

/**
 * Convert a quantised `SkinBinding` chunk (uint8 indices + uint8 weights
 * sum-to-255) into `VertexWeights[]`, dropping zero-weight slots and
 * renormalising the remaining floats so they sum to exactly 1.
 */
function unpackBinding(
  boneIndices: Uint8Array,
  weights: Uint8Array,
  vertexCount: number,
  idByIndex: readonly Id[],
): VertexWeights[] {
  const out: VertexWeights[] = new Array(vertexCount);
  for (let v = 0; v < vertexCount; v++) {
    const ids: Id[] = [];
    const ws: number[] = [];
    let sum = 0;
    for (let k = 0; k < 4; k++) {
      const w = weights[v * 4 + k] ?? 0;
      if (w === 0) continue;
      const bi = boneIndices[v * 4 + k] ?? 0;
      const id = idByIndex[bi];
      if (id === undefined) continue;
      ids.push(id);
      ws.push(w);
      sum += w;
    }
    if (sum === 0) {
      // Defensive: shouldn't happen with non-empty layers, but if every
      // bone fell below the quantisation floor we just pin to the first bone.
      const fallback = idByIndex[0] ?? '';
      out[v] = fallback
        ? { boneIds: [fallback], weights: [1] }
        : { boneIds: [], weights: [] };
      continue;
    }
    const inv = 1 / sum;
    // Float renormalisation: divide by sum (in uint8 units), not by
    // WEIGHT_UNORM_MAX, so any quantisation drift across the surviving
    // top-4 still totals exactly 1.
    void WEIGHT_UNORM_MAX;
    const wsNorm = ws.map((w) => w * inv);
    out[v] = { boneIds: ids, weights: wsNorm };
  }
  return out;
}
