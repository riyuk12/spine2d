/**
 * Public types for `@s2d/skinning`.
 *
 * Two representations live side-by-side:
 *
 *   - `SkinBinding` — runtime, GPU-ready. Four bone indices + four uint8
 *     weights per vertex, sum-to-255. This is the exact shape consumed by the
 *     renderer (§4 / §8).
 *   - `WeightLayer[]` — editor authoring. One layer per bone holding a dense
 *     Float32Array of influence values across all vertices, suitable for
 *     painting / smoothing.
 *
 * The pair `quantizeWeights` ↔ `dequantizeBinding` translates between the
 * two: editor edits float layers, then quantizes once to upload.
 */

/**
 * Per-vertex linear-blend-skinning binding, GPU-ready.
 *
 *   - `boneIndices.length === vertexCount * 4` (4 bone influences per vertex)
 *   - `weights.length === vertexCount * 4`, unorm uint8 summing to 255
 *
 * Slot `i*4 + k` of `boneIndices` is the bone for influence `k` on vertex
 * `i`; the matching slot in `weights` is its uint8 weight. If a vertex uses
 * fewer than 4 influences the trailing slots are zeroed (weight 0).
 */
export interface SkinBinding {
  /** Stable identifier of the source mesh — for cross-referencing in the document. */
  meshId: string;
  vertexCount: number;
  boneIndices: Uint8Array;
  weights: Uint8Array;
}

/**
 * One bone's influence map across all vertices. Editor-time only.
 *
 *   - `values.length === vertexCount` (one float per vertex)
 *   - values are in `[0, 1]` but no per-vertex sum-to-1 invariant — that is
 *     enforced on quantization.
 */
export interface WeightLayer {
  boneIndex: number;
  values: Float32Array;
}

/** Falloff curves available to the painting brush. */
export type BrushFalloff = 'gaussian' | 'linear' | 'constant';

/** Brush composition modes. `replace` is destructive; the rest blend. */
export type BrushMode = 'add' | 'subtract' | 'smooth' | 'replace';

/**
 * Authoring parameters for the weight-paint brush.
 *
 *   - `radius` — world-space radius of the brush footprint.
 *   - `falloff` — curve over `[0, 1]` along the radius:
 *       gaussian: `exp(-3 * t^2)`,
 *       linear:   `1 - t`,
 *       constant: `1`.
 *   - `strength` — scalar in `[0, 1]` applied to the falloff per stroke.
 *   - `mode` — how the brush combines with existing layer values.
 */
export interface PaintBrush {
  radius: number;
  falloff: BrushFalloff;
  strength: number;
  mode: BrushMode;
}

/**
 * Validation issue produced by `validateBinding`.
 *
 * `severity` is `error` for invariants the renderer relies on, `warning`
 * for cases that render correctly but indicate a likely authoring mistake.
 */
export interface ValidationIssue {
  severity: 'error' | 'warning';
  /** Stable machine-readable code; UI can group by these. */
  code: ValidationCode;
  /** Vertex index the issue is anchored to, or `-1` if global. */
  vertex: number;
  message: string;
}

export type ValidationCode =
  | 'bone-index-out-of-range'
  | 'weight-sum-mismatch'
  | 'nan-weight'
  | 'too-many-influences'
  | 'isolated-vertex'
  | 'array-length-mismatch';

/** Number of bone influences packed per vertex in `SkinBinding`. */
export const INFLUENCES_PER_VERTEX = 4;

/** Unorm scale of weights in `SkinBinding.weights`. They sum to this. */
export const WEIGHT_UNORM_MAX = 255;
