/**
 * Structural subset of `@s2d/skeleton` we depend on.
 *
 * The animation package only needs counts, the parent table, and a way to
 * write into the bones' local transforms. We define the shape here so that:
 *
 *   - the build doesn't depend on @s2d/skeleton having shipped its types yet
 *   - tests can use trivial fixtures
 *
 * When the skeleton package lands, its real `Skeleton` interface should be
 * assignable to `SkeletonLike` (structural typing).
 */

export interface BoneLike {
  /** Index of parent bone, or -1 for roots. */
  parent: number;
  name: string;
  /**
   * Mat3 in column-major order (length 9). Animation writes the bone's local
   * transform here in `applyPoseToSkeleton`. Optional so that tests with
   * lightweight bone records still satisfy the type.
   */
  local?: Float32Array;
  /** Marked true when `local` is mutated so the skeleton recomputes worlds. */
  dirty?: boolean;
}

export interface SkeletonLike {
  bones: BoneLike[];
  /** Optional slot table — animation reads only the length for pose sizing. */
  slots?: { length: number }[];
  /** Optional draw-order length (defaults to slots.length). */
  drawOrderLength?: number;
}
