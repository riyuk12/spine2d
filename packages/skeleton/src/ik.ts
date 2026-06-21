/**
 * Inverse-kinematics solvers — **editor preview only**.
 *
 * The runtime path never runs IK (PLAN §0 Non-Goals, §7). At export time
 * `bakeIkToFk` flattens every IK constraint to FK bone-track keyframes.
 *
 * Both solvers operate on bones already living inside a `Skeleton`. They
 * mutate `bone.local` (rotation only — bone lengths are immutable in this
 * model). Callers are expected to:
 *   1. Call `solveFK` to refresh world transforms.
 *   2. Mark the chain dirty (or just `markDirty(chain[0])`).
 *   3. Call `solveTwoBone` / `solveFabrik`.
 *   4. Call `solveFK` again to publish the new world transforms.
 *
 * No allocation occurs inside the iteration loop — scratch buffers are
 * acquired once up-front from the pool and released on return.
 */

import * as mat3 from './internal/mat3.js';
import { acquireVec2, releaseVec2 } from './internal/scratch.js';
import { solveFK } from './skeleton.js';
import { type Bone, type IkConstraint, NO_PARENT, type Skeleton } from './types.js';

/**
 * Analytic 2-bone IK using the law of cosines.
 *
 * `parent` and `child` must be adjacent bones (child.parent points at
 * parent). `target` is a world-space point. `poleHint`, if supplied, is a
 * world-space point that disambiguates the bend direction — the chain will
 * bend toward the same side as the pole.
 *
 * The function rewrites `parent.local` and `child.local` rotations in place.
 * Bone lengths come from `parent.length` and `child.length`. If the target
 * is unreachable (closer than |L1 - L2| or farther than L1 + L2) the chain
 * is fully stretched / fully folded toward the target.
 *
 * The caller owns the parent's world transform — it must be current
 * (call `solveFK` first). After this returns, the chain is **not** re-solved;
 * call `solveFK(skeleton)` to publish.
 */
export function solveTwoBone(
  skeleton: Skeleton,
  parentIndex: number,
  childIndex: number,
  targetX: number,
  targetY: number,
  poleHintX?: number,
  poleHintY?: number,
): void {
  const bones = skeleton.bones;
  const parent = bones[parentIndex]!;
  const child = bones[childIndex]!;
  if (child.parent !== parentIndex) {
    throw new Error('solveTwoBone: child.parent must equal parentIndex');
  }

  const L1 = parent.length;
  const L2 = child.length;
  if (L1 <= 0 || L2 <= 0) return;

  // Parent's world origin = where the chain is anchored.
  const px = parent.world[4]!;
  const py = parent.world[5]!;

  // Vector from parent origin to target (in world space).
  let dx = targetX - px;
  let dy = targetY - py;
  let dist = Math.hypot(dx, dy);

  // Clamp distance to the reachable interval [|L1-L2|, L1+L2].
  const minReach = Math.abs(L1 - L2);
  const maxReach = L1 + L2;
  const clamped = Math.max(minReach, Math.min(maxReach, dist));
  if (dist < 1e-9) {
    // Degenerate — pick an arbitrary forward direction.
    dx = 1;
    dy = 0;
    dist = 1;
  }

  // World-space angle from parent origin toward target.
  const baseAngle = Math.atan2(dy, dx);

  // Interior angle at the parent joint (law of cosines).
  const cosA = (L1 * L1 + clamped * clamped - L2 * L2) / (2 * L1 * clamped);
  const a = Math.acos(Math.max(-1, Math.min(1, cosA)));

  // Interior angle at the child joint.
  const cosB = (L1 * L1 + L2 * L2 - clamped * clamped) / (2 * L1 * L2);
  const b = Math.acos(Math.max(-1, Math.min(1, cosB)));

  // Pick bend sign from pole hint, defaulting to +1 (elbow bends CCW from
  // the target direction). Chain bends TOWARD the pole.
  let bendSign = 1;
  if (poleHintX !== undefined && poleHintY !== undefined) {
    // Cross of (target - parent) with (pole - parent). Positive => pole is
    // CCW of the target direction; we want elbow CCW too, which in our
    // sign convention means bendSign = -1 (parentWorldAngle = baseAngle -
    // bendSign*a; bendSign=-1 makes the parent rotate +a, putting the elbow
    // CCW from the straight line).
    const phx = poleHintX - px;
    const phy = poleHintY - py;
    const cross = dx * phy - dy * phx;
    if (cross > 0) bendSign = -1;
  }

  // Desired world rotation of the parent bone.
  const parentWorldAngle = baseAngle - bendSign * a;
  // Desired world rotation of the child bone.
  const childWorldAngle = parentWorldAngle + bendSign * (Math.PI - b);

  // Convert each world rotation back to a local rotation relative to the
  // bone's parent. Parent's parent may be NO_PARENT.
  setBoneLocalRotationFromWorldAngle(skeleton, parentIndex, parentWorldAngle);
  // After mutating parent.local, child.parent.world needs refresh before we
  // compute child's local from world — do a tiny two-bone re-solve.
  recomputeWorld(skeleton, parentIndex);
  setBoneLocalRotationFromWorldAngle(skeleton, childIndex, childWorldAngle);
  recomputeWorld(skeleton, childIndex);

  // Caller will solveFK() to propagate to anything downstream.
  parent.dirty = false;
  child.dirty = false;
}

/**
 * FABRIK (Forward And Backward Reaching IK) for chains of length >= 2.
 *
 * `chain` is the bone *indices* root-first, end-effector-last. The end
 * effector's tip is the bone's origin plus its `length` along its local +X.
 *
 * `chain[0]`'s parent is treated as a fixed anchor (its world translation is
 * the root-anchor position). The chain bones' local rotations are rewritten
 * so the last bone's tip lands on `(targetX, targetY)`.
 *
 * Convergence is checked against `tolerance` in world units; the iteration
 * loop bails as soon as the tip is within tolerance, or after `iterations`
 * passes.
 *
 * Allocates only on the first call (scratch positions/lengths arrays are
 * grown as needed and reused via the math pool).
 */
export function solveFabrik(
  skeleton: Skeleton,
  chain: readonly number[],
  targetX: number,
  targetY: number,
  iterations = 10,
  tolerance = 1e-3,
): void {
  const m = chain.length;
  if (m < 2) return;
  const bones = skeleton.bones;

  // Acquire scratch. We use Float32Arrays of size (m+1)*2 to store joint
  // positions (m+1 joints = m bones' origins + final tip). Allocated once
  // per call but pulled from the pool so subsequent calls reuse them.
  const positions = ensureFloat32(scratchPositions, (m + 1) * 2);
  scratchPositions = positions;
  const lengths = ensureFloat32(scratchLengths, m);
  scratchLengths = lengths;

  // Seed joint positions from current world transforms.
  for (let i = 0; i < m; i++) {
    const b = bones[chain[i]!]!;
    positions[i * 2 + 0] = b.world[4]!;
    positions[i * 2 + 1] = b.world[5]!;
    lengths[i] = b.length;
  }
  // Tip = end-effector origin + length along its world +X.
  {
    const tip = acquireVec2();
    const lastBone = bones[chain[m - 1]!]!;
    mat3.transformPoint(tip, lastBone.world, lastBone.length, 0);
    positions[m * 2 + 0] = tip[0]!;
    positions[m * 2 + 1] = tip[1]!;
    releaseVec2(tip);
  }

  // Total reach test — if target is farther than the sum of lengths we
  // fully stretch toward the target and return.
  const rootX = positions[0]!;
  const rootY = positions[1]!;
  let totalLen = 0;
  for (let i = 0; i < m; i++) totalLen += lengths[i]!;
  const dxTotal = targetX - rootX;
  const dyTotal = targetY - rootY;
  const distToTarget = Math.hypot(dxTotal, dyTotal);
  if (distToTarget > totalLen) {
    // Stretch every joint toward the target along the straight line.
    const inv = distToTarget > 0 ? 1 / distToTarget : 0;
    const ux = dxTotal * inv;
    const uy = dyTotal * inv;
    let cx = rootX;
    let cy = rootY;
    for (let i = 0; i < m; i++) {
      cx += ux * lengths[i]!;
      cy += uy * lengths[i]!;
      positions[(i + 1) * 2 + 0] = cx;
      positions[(i + 1) * 2 + 1] = cy;
    }
  } else {
    // FABRIK iterations.
    for (let iter = 0; iter < iterations; iter++) {
      // -- Backward pass: place tip on target, walk back toward root --
      positions[m * 2 + 0] = targetX;
      positions[m * 2 + 1] = targetY;
      for (let i = m - 1; i >= 0; i--) {
        const nx = positions[(i + 1) * 2 + 0]!;
        const ny = positions[(i + 1) * 2 + 1]!;
        const cx = positions[i * 2 + 0]!;
        const cy = positions[i * 2 + 1]!;
        const ex = cx - nx;
        const ey = cy - ny;
        const d = Math.hypot(ex, ey);
        const k = d > 1e-12 ? lengths[i]! / d : 0;
        positions[i * 2 + 0] = nx + ex * k;
        positions[i * 2 + 1] = ny + ey * k;
      }
      // -- Forward pass: pin root, walk back out to tip --
      positions[0] = rootX;
      positions[1] = rootY;
      for (let i = 0; i < m; i++) {
        const cx = positions[i * 2 + 0]!;
        const cy = positions[i * 2 + 1]!;
        const nx = positions[(i + 1) * 2 + 0]!;
        const ny = positions[(i + 1) * 2 + 1]!;
        const ex = nx - cx;
        const ey = ny - cy;
        const d = Math.hypot(ex, ey);
        const k = d > 1e-12 ? lengths[i]! / d : 0;
        positions[(i + 1) * 2 + 0] = cx + ex * k;
        positions[(i + 1) * 2 + 1] = cy + ey * k;
      }
      // Convergence check.
      const tipX = positions[m * 2 + 0]!;
      const tipY = positions[m * 2 + 1]!;
      const err = Math.hypot(tipX - targetX, tipY - targetY);
      if (err <= tolerance) break;
    }
  }

  // ---- Convert resolved joint positions back to bone local rotations. ----
  for (let i = 0; i < m; i++) {
    const cx = positions[i * 2 + 0]!;
    const cy = positions[i * 2 + 1]!;
    const nx = positions[(i + 1) * 2 + 0]!;
    const ny = positions[(i + 1) * 2 + 1]!;
    const worldAngle = Math.atan2(ny - cy, nx - cx);
    setBoneLocalRotationFromWorldAngle(skeleton, chain[i]!, worldAngle);
    recomputeWorld(skeleton, chain[i]!);
  }
}

/**
 * Convert an editor-side IK constraint plus an animation track into a set
 * of baked FK keyframes.
 *
 * This is the export-pipeline entry point (PLAN §16 step 1). The animation
 * argument is intentionally typed structurally — `@s2d/animation` (Module
 * 9) owns the concrete `Animation` type; we only need read access to the
 * IK target's translation keyframes and write access to bone-track
 * rotation keyframes for the chain.
 *
 * Strategy:
 *   1. For each unique time on the target's translation track:
 *        a. Reset the skeleton to bind pose.
 *        b. Apply all *other* animation tracks at that time (caller
 *           responsibility — see `applySamplerAt`).
 *        c. Move the IK target bone to its keyframe value.
 *        d. Run `solveTwoBone` or `solveFabrik` depending on chain length.
 *        e. Snapshot every chain bone's local rotation into an FK keyframe.
 *   2. Strip the IK constraint from the animation; emit the new FK keyframes
 *      via `pushKeyframe`.
 *
 * For chain-length-2 we use the analytic solver; for length >= 3 FABRIK.
 *
 * @param skeleton          working skeleton (will be mutated then reset).
 * @param ikConstraints     constraints to bake.
 * @param animation         opaque animation handle, accessed via callbacks.
 * @param applySamplerAt    apply all non-IK tracks at the given time.
 * @param targetTimes       sorted, unique sample times to bake.
 * @param targetPositionAt  read the target bone's world position at a time.
 * @param pushKeyframe      sink for the produced FK rotation keyframes.
 */
export function bakeIkToFk(
  skeleton: Skeleton,
  ikConstraints: readonly IkConstraint[],
  applySamplerAt: (time: number) => void,
  targetTimes: readonly number[],
  targetPositionAt: (constraint: IkConstraint, time: number, out: Float32Array) => void,
  pushKeyframe: (boneIndex: number, time: number, rotationRad: number) => void,
): void {
  const tmp = acquireVec2();
  try {
    for (let t = 0; t < targetTimes.length; t++) {
      const time = targetTimes[t]!;
      applySamplerAt(time);
      solveFK(skeleton);
      for (let c = 0; c < ikConstraints.length; c++) {
        const k = ikConstraints[c]!;
        targetPositionAt(k, time, tmp);
        const tx = tmp[0]!;
        const ty = tmp[1]!;
        if (k.chain.length === 2) {
          const parent = k.chain[0]!;
          const child = k.chain[1]!;
          let pole: [number, number] | undefined;
          if (k.poleHint !== undefined) {
            const pb = skeleton.bones[k.poleHint]!;
            pole = [pb.world[4]!, pb.world[5]!];
          }
          solveTwoBone(
            skeleton,
            parent,
            child,
            tx,
            ty,
            pole?.[0],
            pole?.[1],
          );
        } else if (k.chain.length >= 3) {
          solveFabrik(skeleton, k.chain, tx, ty, k.iterations, k.tolerance ?? 1e-3);
        }
        // Snapshot rotations of every bone in the chain.
        for (let i = 0; i < k.chain.length; i++) {
          const bi = k.chain[i]!;
          const b = skeleton.bones[bi]!;
          const rot = mat3.getRotation(b.local);
          pushKeyframe(bi, time, rot);
        }
      }
    }
  } finally {
    releaseVec2(tmp);
  }
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Set a bone's local rotation so that its *world* rotation equals
 * `worldAngle`. Preserves the bone's local translation and scale.
 *
 * Implementation: localAngle = worldAngle - parentWorldAngle. Works when
 * parent has no shear/non-uniform scale (the editor enforces this; the
 * binary format can't represent it either).
 */
function setBoneLocalRotationFromWorldAngle(
  skeleton: Skeleton,
  boneIndex: number,
  worldAngle: number,
): void {
  const b = skeleton.bones[boneIndex]!;
  let parentWorldAngle = 0;
  if (b.parent !== NO_PARENT) {
    parentWorldAngle = mat3.getRotation(skeleton.bones[b.parent]!.world);
  }
  mat3.setRotation(b.local, worldAngle - parentWorldAngle);
}

/** Recompute a single bone's world transform from its parent. */
function recomputeWorld(skeleton: Skeleton, boneIndex: number): void {
  const b = skeleton.bones[boneIndex]!;
  if (b.parent === NO_PARENT) {
    mat3.copy(b.world, b.local);
  } else {
    mat3.multiply(b.world, skeleton.bones[b.parent]!.world, b.local);
  }
}

// Scratch buffers for FABRIK. Kept module-level (singleton-per-process) so
// the IK loop never allocates. Grown on demand.
let scratchPositions: Float32Array = new Float32Array(0);
let scratchLengths: Float32Array = new Float32Array(0);

function ensureFloat32(current: Float32Array, size: number): Float32Array {
  if (current.length >= size) return current;
  // Grow geometrically to amortize across calls — the FABRIK loop itself
  // never triggers this branch because chain length is fixed per call.
  let next = current.length || 8;
  while (next < size) next *= 2;
  return new Float32Array(next);
}

/** Test-only: drop scratch caches. */
export function _resetScratchForTests(): void {
  scratchPositions = new Float32Array(0);
  scratchLengths = new Float32Array(0);
}

// Re-export Bone for tooling that imports from `./ik.js` directly.
export type { Bone };
