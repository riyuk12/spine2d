/**
 * Quantisation between the editor-time `WeightLayer[]` representation and
 * the runtime `SkinBinding` (uint8, top-4 influences per vertex).
 *
 * The shader contract (see `@s2d/renderer` CONTRACT §"Vertex layout") is:
 *
 *   - exactly 4 bone influences per vertex
 *   - boneIdx: 4 × u8
 *   - weight:  4 × u8, sum = 255
 *
 * The largest-remainder distribution is delegated to
 * `@s2d/math.quantizeNormalized` to keep the per-vertex rounding policy
 * consistent with the rest of the codebase (animation keyframe weights
 * use the same primitive).
 */

import { quantize } from '@s2d/math';

import type { SkinBinding, ValidationIssue, WeightLayer } from './types.js';
import { INFLUENCES_PER_VERTEX, WEIGHT_UNORM_MAX } from './types.js';

/**
 * Pick the top-`INFLUENCES_PER_VERTEX` (= 4) bones per vertex from a set
 * of `WeightLayer`s, renormalise them, and produce a GPU-ready
 * `SkinBinding`.
 *
 * Bones with index ≥ 256 are clamped to 255 (the uint8 layout caps bone
 * count at 256). The PLAN budget is 128 bones per skeleton, so this is a
 * soft safety net rather than a working constraint.
 */
export function quantizeWeights(
  layers: readonly WeightLayer[],
  vertexCount: number,
  meshId: string,
): SkinBinding {
  if (layers.length === 0) {
    return zeroBinding(meshId, vertexCount);
  }
  for (const l of layers) {
    if (l.values.length !== vertexCount) {
      throw new Error(
        `[skinning] quantizeWeights: layer for bone ${l.boneIndex} has ${l.values.length} values, expected ${vertexCount}`,
      );
    }
  }

  const boneIndices = new Uint8Array(vertexCount * INFLUENCES_PER_VERTEX);
  const weights = new Uint8Array(vertexCount * INFLUENCES_PER_VERTEX);

  // Per-vertex top-K selection. K is small (4), so a partial-sort of the
  // four largest is cheaper than sorting all layers.
  const topVals = new Float64Array(INFLUENCES_PER_VERTEX);
  const topBones = new Int32Array(INFLUENCES_PER_VERTEX);
  const out = new Uint8Array(INFLUENCES_PER_VERTEX);

  for (let v = 0; v < vertexCount; v++) {
    topVals.fill(0);
    topBones.fill(-1);

    for (let li = 0; li < layers.length; li++) {
      const w = layers[li]!.values[v]!;
      if (!(w > 0)) continue;
      // Insert into top-4 if `w` beats the current minimum.
      let minIdx = 0;
      for (let k = 1; k < INFLUENCES_PER_VERTEX; k++) {
        if (topVals[k]! < topVals[minIdx]!) minIdx = k;
      }
      if (w > topVals[minIdx]!) {
        topVals[minIdx] = w;
        topBones[minIdx] = layers[li]!.boneIndex;
      }
    }

    // Largest-remainder normalisation to sum 255 across the 4 slots.
    quantize.quantizeNormalized(out, topVals);

    // Pack into output. We sort by descending weight so the dominant
    // bone always lands in slot 0 — convenient for editor visualisation
    // (highlight the strongest influence) and for any quick "primary
    // bone" lookups.
    const order = sortDescending4(topVals);

    const base = v * INFLUENCES_PER_VERTEX;
    for (let k = 0; k < INFLUENCES_PER_VERTEX; k++) {
      const src = order[k]!;
      const bi = topBones[src]!;
      boneIndices[base + k] = bi < 0 ? 0 : Math.min(bi, 0xff);
      weights[base + k] = out[src]!;
    }

    // If no bone had any weight, `quantizeNormalized` defaults to (255,0,0,0)
    // on the supplied slot order. `topBones[0]` may still be -1 at this
    // point; clamp to bone 0 so the renderer reads a valid bone matrix.
    if (topBones[order[0]!]! < 0) {
      boneIndices[base] = 0;
      weights[base] = WEIGHT_UNORM_MAX;
      for (let k = 1; k < INFLUENCES_PER_VERTEX; k++) {
        weights[base + k] = 0;
        boneIndices[base + k] = 0;
      }
    }
  }

  return {
    meshId,
    vertexCount,
    boneIndices,
    weights,
  };
}

/**
 * Inverse: explode a binding back into per-bone `WeightLayer`s for editor
 * display. Pass the total skeleton bone count so the result includes a
 * layer per bone (most will be all-zero) — that matches the layered UI
 * where bones appear in the bone list whether or not they have influence.
 *
 * Returns one layer per bone index in `[0, boneCount)`.
 */
export function dequantizeBinding(
  binding: SkinBinding,
  boneCount: number,
): WeightLayer[] {
  const layers: WeightLayer[] = new Array(boneCount);
  for (let b = 0; b < boneCount; b++) {
    layers[b] = { boneIndex: b, values: new Float32Array(binding.vertexCount) };
  }
  const inv = 1 / WEIGHT_UNORM_MAX;
  for (let v = 0; v < binding.vertexCount; v++) {
    const base = v * INFLUENCES_PER_VERTEX;
    for (let k = 0; k < INFLUENCES_PER_VERTEX; k++) {
      const w = binding.weights[base + k]!;
      if (w === 0) continue;
      const bi = binding.boneIndices[base + k]!;
      if (bi >= boneCount) continue; // ignore out-of-range; validator flags this
      layers[bi]!.values[v] = w * inv;
    }
  }
  return layers;
}

/**
 * Cheap pre-quantisation sanity check — returns vertex indices that have
 * no positive influence in any layer (they would quantise to bone 0 with
 * weight 255, an authoring smell rather than a hard error).
 */
export function findIsolatedVertices(
  layers: readonly WeightLayer[],
  vertexCount: number,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (let v = 0; v < vertexCount; v++) {
    let any = false;
    for (let li = 0; li < layers.length; li++) {
      if (layers[li]!.values[v]! > 0) {
        any = true;
        break;
      }
    }
    if (!any) {
      issues.push({
        severity: 'warning',
        code: 'isolated-vertex',
        vertex: v,
        message: `vertex ${v} has no positive bone influence; defaulting to bone 0`,
      });
    }
  }
  return issues;
}

function zeroBinding(meshId: string, vertexCount: number): SkinBinding {
  const boneIndices = new Uint8Array(vertexCount * INFLUENCES_PER_VERTEX);
  const weights = new Uint8Array(vertexCount * INFLUENCES_PER_VERTEX);
  for (let v = 0; v < vertexCount; v++) {
    weights[v * INFLUENCES_PER_VERTEX] = WEIGHT_UNORM_MAX;
  }
  return { meshId, vertexCount, boneIndices, weights };
}

/**
 * Return an index permutation of `vals` (length 4) sorted by descending
 * value. We do this in-line with a tiny insertion sort — INFLUENCES_PER_VERTEX
 * is a compile-time constant of 4, so this is unconditionally cheap.
 */
function sortDescending4(vals: Float64Array): Uint8Array {
  const idx = SORT_SCRATCH;
  idx[0] = 0;
  idx[1] = 1;
  idx[2] = 2;
  idx[3] = 3;
  // Insertion sort on indices.
  for (let i = 1; i < 4; i++) {
    const key = idx[i]!;
    const keyVal = vals[key]!;
    let j = i - 1;
    while (j >= 0 && vals[idx[j]!]! < keyVal) {
      idx[j + 1] = idx[j]!;
      j--;
    }
    idx[j + 1] = key;
  }
  return idx;
}

// Module-level — quantizeWeights is single-threaded and not re-entrant.
const SORT_SCRATCH = new Uint8Array(INFLUENCES_PER_VERTEX);
