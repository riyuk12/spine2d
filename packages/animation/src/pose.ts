/**
 * Pose buffer allocation and write-back.
 *
 * The Pose is the contract surface between the animation sampler and the
 * renderer / skeleton FK step. It is the *only* allocation we accept on the
 * animation side, and only at clip load time — never per-frame.
 */

import type { SkeletonLike } from './skeleton-shim.js';
import {
  BONE_COS,
  BONE_SIN,
  BONE_STRIDE,
  BONE_SX,
  BONE_SY,
  BONE_TX,
  BONE_TY,
  type Pose,
} from './types.js';

/**
 * Allocate a Pose sized to `skeleton`. Initialises bones to identity
 * (cos=1, sin=0, sx=sy=1, tx=ty=0), slots to opaque white, no attachments,
 * and a default draw order of 0..N-1.
 */
export function createPose(skeleton: SkeletonLike): Pose {
  const boneCount = skeleton.bones.length;
  const slotCount = skeleton.slots?.length ?? 0;
  const drawOrderLength = skeleton.drawOrderLength ?? slotCount;

  const bonesLocal = new Float32Array(boneCount * BONE_STRIDE);
  for (let i = 0; i < boneCount; i++) {
    const o = i * BONE_STRIDE;
    bonesLocal[o + BONE_TX] = 0;
    bonesLocal[o + BONE_TY] = 0;
    bonesLocal[o + BONE_COS] = 1;
    bonesLocal[o + BONE_SIN] = 0;
    bonesLocal[o + BONE_SX] = 1;
    bonesLocal[o + BONE_SY] = 1;
  }

  const slotColors = new Uint32Array(slotCount);
  slotColors.fill(0xffffffff);

  const slotAttachments = new Int16Array(slotCount);
  slotAttachments.fill(-1);

  const drawOrder = new Uint16Array(drawOrderLength);
  for (let i = 0; i < drawOrderLength; i++) drawOrder[i] = i;

  return { bonesLocal, slotColors, slotAttachments, drawOrder };
}

/**
 * Expand the 6-float-per-bone packed pose into each bone's mat3 `local`
 * transform and mark it dirty so the skeleton's FK pass recomputes worlds.
 *
 * Mat3 column-major:
 *   [ sx*cos, sx*sin, 0,
 *    -sy*sin, sy*cos, 0,
 *     tx,     ty,     1 ]
 */
export function applyPoseToSkeleton(skeleton: SkeletonLike, pose: Pose): void {
  const bones = skeleton.bones;
  const data = pose.bonesLocal;
  const n = bones.length;
  for (let i = 0; i < n; i++) {
    const o = i * BONE_STRIDE;
    const tx = data[o + BONE_TX] ?? 0;
    const ty = data[o + BONE_TY] ?? 0;
    const co = data[o + BONE_COS] ?? 1;
    const si = data[o + BONE_SIN] ?? 0;
    const sx = data[o + BONE_SX] ?? 1;
    const sy = data[o + BONE_SY] ?? 1;
    const b = bones[i];
    if (b === undefined) continue;
    let m = b.local;
    if (m === undefined || m.length < 9) {
      m = new Float32Array(9);
      b.local = m;
    }
    m[0] = sx * co;
    m[1] = sx * si;
    m[2] = 0;
    m[3] = -sy * si;
    m[4] = sy * co;
    m[5] = 0;
    m[6] = tx;
    m[7] = ty;
    m[8] = 1;
    b.dirty = true;
  }
}
