/**
 * `@s2d/skinning` — Module 8 of the spine2d motion-graphics editor.
 *
 * Owns:
 *   - Auto-weighting via simplified bone heat diffusion (Pinocchio-style).
 *   - Editor-time weight painting (brush + Laplacian smoothing).
 *   - Quantisation between editor `WeightLayer[]` and GPU `SkinBinding`.
 *   - Validation against the renderer's vertex-format contract.
 *   - Shader-bridge packing into the exact f16+unorm16+u8 layout.
 *
 * All operations are pure (return new state) to play well with the
 * document undo stack (Module 11). Runtime never recomputes weights —
 * those are baked into the `.s2d` file at export.
 *
 * See `CONTRACT.md` for the stable surface and `PLAN.md §8` for design.
 */

export type {
  BrushFalloff,
  BrushMode,
  PaintBrush,
  SkinBinding,
  ValidationCode,
  ValidationIssue,
  WeightLayer,
} from './types.js';
export { INFLUENCES_PER_VERTEX, WEIGHT_UNORM_MAX } from './types.js';

export { autoWeight, computeWeightLayers, type AutoWeightOptions } from './auto-weight.js';

export { applyBrush, smoothWeights } from './paint.js';

export {
  dequantizeBinding,
  findIsolatedVertices,
  quantizeWeights,
} from './quantize.js';

export { validateBinding, type ValidateBindingOptions } from './validate.js';

export {
  fromFloat16,
  fromUnorm16,
  packSkinningVertexAttributes,
  toFloat16,
  toUnorm16,
  type SkinnedVertexAttributes,
} from './shader-bridge.js';

export {
  buildAdjacency,
  getAdjacency,
  invalidateAdjacency,
  vertexPosition,
  type Adjacency,
} from './mesh-graph.js';

export {
  closestPointOnBone,
  closestPointOnSegment,
  distanceToBone,
  distanceToBoneSquared,
  pointSegmentDistanceSquared,
  segmentsIntersect,
} from './bone-distance.js';
