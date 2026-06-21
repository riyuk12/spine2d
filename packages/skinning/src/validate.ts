/**
 * Static validation for a `SkinBinding`. Every issue carries a stable
 * `code` so the editor can group / filter them; severities split
 * "renderer would misbehave" (`error`) from "authoring smell" (`warning`).
 */

import type { SkinBinding, ValidationIssue } from './types.js';
import { INFLUENCES_PER_VERTEX, WEIGHT_UNORM_MAX } from './types.js';

export interface ValidateBindingOptions {
  /**
   * Number of bones in the target skeleton. Validation flags any
   * `boneIndices` entry that is ≥ `boneCount`. Omitting it skips that
   * specific check (useful when validating a binding before the
   * skeleton is finalised).
   */
  boneCount?: number;
  /**
   * Tolerance for the weight-sum check. Round-to-nearest quantisation
   * may legitimately produce sums of `255 ± epsilon` after editor
   * touch-ups; default `0` enforces the strict invariant.
   * @default 0
   */
  sumTolerance?: number;
}

/**
 * Validate a quantised binding against the renderer contract.
 *
 *   - bone indices in `[0, boneCount)` if `boneCount` is supplied
 *   - each vertex's four weights sum to `WEIGHT_UNORM_MAX` (= 255)
 *   - no `NaN` weights (impossible for uint8 storage, but checked for
 *     the symmetric float-side use case where someone has cast a
 *     `Float32Array` through this function during testing)
 *   - exactly `INFLUENCES_PER_VERTEX` (= 4) slots — overflow / underflow
 *     of the boneIndices/weights arrays is flagged once globally
 *   - per-vertex: at least one non-zero weight (catches `0,0,0,0`
 *     vertices that would render as bone-0 fallback)
 */
export function validateBinding(
  binding: SkinBinding,
  options: ValidateBindingOptions = {},
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const expectedLen = binding.vertexCount * INFLUENCES_PER_VERTEX;
  const tolerance = options.sumTolerance ?? 0;
  const boneCount = options.boneCount;

  if (binding.boneIndices.length !== expectedLen || binding.weights.length !== expectedLen) {
    issues.push({
      severity: 'error',
      code: 'array-length-mismatch',
      vertex: -1,
      message: `boneIndices/weights length ${binding.boneIndices.length}/${binding.weights.length} != ${expectedLen} (vertexCount × ${INFLUENCES_PER_VERTEX})`,
    });
    // Don't try to walk the arrays in this case — the indexing would be unsafe.
    return issues;
  }

  for (let v = 0; v < binding.vertexCount; v++) {
    const base = v * INFLUENCES_PER_VERTEX;
    let sum = 0;
    let nonZero = 0;
    for (let k = 0; k < INFLUENCES_PER_VERTEX; k++) {
      const w = binding.weights[base + k]!;
      const bi = binding.boneIndices[base + k]!;
      if (Number.isNaN(w)) {
        issues.push({
          severity: 'error',
          code: 'nan-weight',
          vertex: v,
          message: `vertex ${v} weight[${k}] is NaN`,
        });
      }
      if (boneCount !== undefined && w > 0 && (bi < 0 || bi >= boneCount)) {
        issues.push({
          severity: 'error',
          code: 'bone-index-out-of-range',
          vertex: v,
          message: `vertex ${v} influence[${k}] references bone ${bi}, skeleton has ${boneCount} bones`,
        });
      }
      sum += w;
      if (w > 0) nonZero++;
    }
    if (nonZero === 0) {
      issues.push({
        severity: 'warning',
        code: 'isolated-vertex',
        vertex: v,
        message: `vertex ${v} has zero weight in all 4 slots (will render as bone 0 fallback)`,
      });
    }
    if (Math.abs(sum - WEIGHT_UNORM_MAX) > tolerance) {
      issues.push({
        severity: 'error',
        code: 'weight-sum-mismatch',
        vertex: v,
        message: `vertex ${v} weights sum to ${sum}, expected ${WEIGHT_UNORM_MAX}`,
      });
    }
    // "Too many influences" can't actually occur in this layout (slot
    // count is fixed at 4), but the validator preserves the code in
    // case the editor extends layers per vertex during authoring and
    // re-uses this checker on the pre-quantised form.
    if (nonZero > INFLUENCES_PER_VERTEX) {
      issues.push({
        severity: 'error',
        code: 'too-many-influences',
        vertex: v,
        message: `vertex ${v} has ${nonZero} non-zero influences, max ${INFLUENCES_PER_VERTEX}`,
      });
    }
  }

  return issues;
}
