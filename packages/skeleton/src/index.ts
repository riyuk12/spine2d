/**
 * `@s2d/skeleton` — bone hierarchy, FK, IK (editor preview), skinning
 * matrix packing for the spine2d motion-graphics editor.
 *
 * The public API is intentionally function-oriented (no classes) to keep
 * tree-shaking effective in the runtime bundle. See `CONTRACT.md`.
 */

export type {
  Bone,
  BoneDesc,
  IkConstraint,
  Mat3,
  Skeleton,
} from './types.js';
export { NO_PARENT } from './types.js';

export {
  createSkeleton,
  getBoneWorldPosition,
  getBoneWorldTip,
  getSkinningMatrices,
  markDirty,
  resetToBindPose,
  setLocalRotation,
  setLocalScale,
  setLocalTRS,
  setLocalTranslation,
  SKINNING_FLOATS_PER_BONE,
  solveFK,
} from './skeleton.js';

export { bakeIkToFk, solveFabrik, solveTwoBone } from './ik.js';

export { applyConstraints, sortConstraintsByPriority } from './constraints.js';

export {
  addBone,
  hitTest,
  mirrorBone,
  removeBone,
  reparentBone,
} from './editor.js';

export {
  type BoneBin,
  type BoneDoc,
  type SkeletonBin,
  type SkeletonDoc,
  docToBin,
  fromBin,
  fromDoc,
  snapshotBone,
  toBin,
  toDoc,
} from './serialize.js';
