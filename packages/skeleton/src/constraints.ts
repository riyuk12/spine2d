/**
 * Constraint application — currently just IK, but the shape is designed to
 * accept future twist / aim / path constraints with no API churn.
 *
 * Constraints run **after** FK each frame in the editor. They mutate bone
 * locals and then a final FK pass publishes the result. The runtime path
 * never executes this code — see `bakeIkToFk` in `./ik.ts`.
 */

import { solveFabrik, solveTwoBone } from './ik.js';
import { solveFK } from './skeleton.js';
import { NO_PARENT, type IkConstraint, type Skeleton } from './types.js';

export type { IkConstraint };

/**
 * Apply every IK constraint in `constraints` to the skeleton, in array
 * order (caller's responsibility to sort by priority — see
 * `sortConstraintsByPriority` if you want a stable default).
 *
 * For each constraint:
 *   1. Resolve the target bone's world translation as the IK goal.
 *   2. Dispatch to `solveTwoBone` for 2-bone chains, `solveFabrik` otherwise.
 *   3. Mark the chain dirty so the final `solveFK` propagates downstream.
 *
 * After all constraints are processed, the function runs one `solveFK` so
 * the skeleton's `world` matrices reflect the constrained pose. The caller
 * can then call `getSkinningMatrices` directly.
 */
export function applyConstraints(
  skeleton: Skeleton,
  constraints: readonly IkConstraint[],
): void {
  if (constraints.length === 0) return;
  // Make sure world matrices are current before reading target positions.
  solveFK(skeleton);

  const bones = skeleton.bones;
  for (let i = 0; i < constraints.length; i++) {
    const k = constraints[i]!;
    if (k.chain.length === 0) continue;
    const tBone = bones[k.target]!;
    const tx = tBone.world[4]!;
    const ty = tBone.world[5]!;

    if (k.chain.length === 2) {
      const parentIdx = k.chain[0]!;
      const childIdx = k.chain[1]!;
      let poleX: number | undefined;
      let poleY: number | undefined;
      if (k.poleHint !== undefined) {
        const pb = bones[k.poleHint]!;
        poleX = pb.world[4]!;
        poleY = pb.world[5]!;
      }
      solveTwoBone(skeleton, parentIdx, childIdx, tx, ty, poleX, poleY);
    } else if (k.chain.length >= 3) {
      solveFabrik(skeleton, k.chain, tx, ty, k.iterations, k.tolerance ?? 1e-3);
    }
    // The IK solvers updated the chain bones' world matrices directly and
    // left them clean. Children OUTSIDE the chain that depend on any chain
    // bone are now stale; mark them dirty so the next FK pass refreshes
    // them (without overwriting the IK-solved bones themselves).
    const chainSet = new Set(k.chain);
    const endEffector = k.chain[k.chain.length - 1]!;
    for (let bi = endEffector + 1; bi < bones.length; bi++) {
      const b = bones[bi]!;
      if (chainSet.has(bi)) continue;
      if (b.parent !== NO_PARENT && (chainSet.has(b.parent) || bones[b.parent]!.dirty)) {
        b.dirty = true;
      }
    }
  }

  solveFK(skeleton);
}

/**
 * Stable sort constraints by descending priority (higher priority runs
 * first). Constraints without a `priority` field default to 0. Returns a
 * new array — does not mutate input.
 *
 * Convenience helper; callers may instead supply a pre-sorted array.
 */
export function sortConstraintsByPriority<T extends IkConstraint & { priority?: number }>(
  constraints: readonly T[],
): T[] {
  const indexed = constraints.map((c, i) => ({ c, i }));
  indexed.sort((a, b) => (b.c.priority ?? 0) - (a.c.priority ?? 0) || a.i - b.i);
  return indexed.map((x) => x.c);
}
