import { describe, expect, it } from 'vitest';
import { applyPoseToSkeleton, createPose } from '../pose.js';
import {
  BONE_COS,
  BONE_SIN,
  BONE_STRIDE,
  BONE_SX,
  BONE_SY,
  BONE_TX,
  BONE_TY,
} from '../types.js';
import { makeSkeleton } from './fixtures.js';

describe('pose', () => {
  it('createPose initialises bones to identity', () => {
    const skel = makeSkeleton(3, 2);
    const pose = createPose(skel);
    expect(pose.bonesLocal.length).toBe(3 * BONE_STRIDE);
    expect(pose.slotColors.length).toBe(2);
    expect(pose.slotColors[0]).toBe(0xffffffff);
    expect(pose.slotAttachments[0]).toBe(-1);
    for (let i = 0; i < 3; i++) {
      const o = i * BONE_STRIDE;
      expect(pose.bonesLocal[o + BONE_COS]).toBe(1);
      expect(pose.bonesLocal[o + BONE_SIN]).toBe(0);
      expect(pose.bonesLocal[o + BONE_SX]).toBe(1);
      expect(pose.bonesLocal[o + BONE_SY]).toBe(1);
    }
  });

  it('applyPoseToSkeleton writes column-major mat3 and marks dirty', () => {
    const skel = makeSkeleton(1);
    const pose = createPose(skel);
    pose.bonesLocal[BONE_TX] = 7;
    pose.bonesLocal[BONE_TY] = 11;
    pose.bonesLocal[BONE_COS] = Math.cos(Math.PI / 2);
    pose.bonesLocal[BONE_SIN] = Math.sin(Math.PI / 2);
    pose.bonesLocal[BONE_SX] = 2;
    pose.bonesLocal[BONE_SY] = 3;

    applyPoseToSkeleton(skel, pose);
    const b = skel.bones[0];
    expect(b?.dirty).toBe(true);
    const m = b?.local;
    expect(m).toBeDefined();
    if (!m) return;
    // Expect ~[0, 2, 0, -3, 0, 0, 7, 11, 1]
    expect(m[0]).toBeCloseTo(0, 5);
    expect(m[1]).toBeCloseTo(2, 5);
    expect(m[3]).toBeCloseTo(-3, 5);
    expect(m[4]).toBeCloseTo(0, 5);
    expect(m[6]).toBe(7);
    expect(m[7]).toBe(11);
    expect(m[8]).toBe(1);
  });
});
