/**
 * @s2d/animation — public barrel.
 *
 * See CONTRACT.md for the API surface guarantee.
 */

export {
  BONE_COS,
  BONE_SIN,
  BONE_STRIDE,
  BONE_SX,
  BONE_SY,
  BONE_TX,
  BONE_TY,
  Interp,
  TrackType,
  type Animation,
  type Keyframe,
  type Pose,
  type Track,
} from './types.js';

export { EventEmitter, type EventListener, type EventTrack } from './events.js';

export {
  bezierEase,
  evalPrecomputed,
  precomputeBezier,
  type BezierCoefficients,
} from './bezier-eval.js';

export { AnimationSampler } from './sampler.js';
export { AnimationMixer } from './mixer.js';
export { BoneMask } from './mask.js';

export { applyPoseToSkeleton, createPose } from './pose.js';

export {
  compressTrack,
  decompressTrack,
  dropRedundantKeyframes,
  type CompressedTrack,
  type PropertyRange,
} from './keyframe-encoding.js';

export { sampleDeform, type DeformTrack } from './deform-sampler.js';

export type { BoneLike, SkeletonLike } from './skeleton-shim.js';
