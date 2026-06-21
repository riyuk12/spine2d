import { describe, expect, it } from 'vitest';
import { AnimationMixer } from '../mixer.js';
import { AnimationSampler } from '../sampler.js';
import { BoneMask } from '../mask.js';
import { createPose } from '../pose.js';
import { BONE_TX, BONE_TY, TrackType } from '../types.js';
import { animation, key, makeBranchedSkeleton, makeSkeleton, track } from './fixtures.js';

describe('AnimationMixer', () => {
  it('weighted blend of two translate layers', () => {
    const skel = makeSkeleton(1);
    const a = animation('a', 1000, [
      track(TrackType.BoneTranslate, 0, [key(0, [100, 0]), key(1000, [100, 0])]),
    ]);
    const b = animation('b', 1000, [
      track(TrackType.BoneTranslate, 0, [key(0, [0, 200]), key(1000, [0, 200])]),
    ]);
    const sa = new AnimationSampler(a, skel);
    const sb = new AnimationSampler(b, skel);
    const mixer = new AnimationMixer(skel);
    mixer.addLayer(sa, 0.5);
    mixer.addLayer(sb, 0.5);

    const pose = createPose(skel);
    mixer.tick(16, pose);
    // 0.5 * 100 + 0.5 * 0 = 50, 0.5 * 0 + 0.5 * 200 = 100
    expect(pose.bonesLocal[BONE_TX]).toBeCloseTo(50, 4);
    expect(pose.bonesLocal[BONE_TY]).toBeCloseTo(100, 4);
  });

  it('crossfade ramps weights from start to finish', () => {
    const skel = makeSkeleton(1);
    const a = animation('a', 1000, [
      track(TrackType.BoneTranslate, 0, [key(0, [100, 0]), key(1000, [100, 0])]),
    ]);
    const b = animation('b', 1000, [
      track(TrackType.BoneTranslate, 0, [key(0, [0, 100]), key(1000, [0, 100])]),
    ]);
    const mixer = new AnimationMixer(skel);
    const sa = new AnimationSampler(a, skel);
    const sb = new AnimationSampler(b, skel);
    const idA = mixer.addLayer(sa, 1);
    const idB = mixer.addLayer(sb, 0);
    mixer.crossfade(idA, idB, 1000);

    const pose = createPose(skel);
    // halfway through fade -> equal weights
    mixer.tick(500, pose);
    expect(pose.bonesLocal[BONE_TX]).toBeCloseTo(50, 3);
    expect(pose.bonesLocal[BONE_TY]).toBeCloseTo(50, 3);
    // end of fade -> b is dominant
    mixer.tick(500, pose);
    expect(pose.bonesLocal[BONE_TX]).toBeCloseTo(0, 3);
    expect(pose.bonesLocal[BONE_TY]).toBeCloseTo(100, 3);
  });

  it('bone mask restricts layer influence to selected bones', () => {
    const skel = makeBranchedSkeleton(); // 6 bones
    const a = animation('a', 1000, [
      track(TrackType.BoneTranslate, 1, [key(0, [10, 10]), key(1000, [10, 10])]),
      track(TrackType.BoneTranslate, 4, [key(0, [20, 20]), key(1000, [20, 20])]),
    ]);
    const sa = new AnimationSampler(a, skel);
    const mask = new BoneMask(skel.bones.length);
    // Only bone 1 gets full weight; bone 4 gets nothing.
    mask.setBone(1, 1);
    const mixer = new AnimationMixer(skel);
    mixer.addLayer(sa, 1, mask);
    const pose = createPose(skel);
    mixer.tick(16, pose);
    // Bone 1 reflects layer; bone 4 stays at identity.
    expect(pose.bonesLocal[1 * 6 + BONE_TX]).toBeCloseTo(10, 4);
    expect(pose.bonesLocal[1 * 6 + BONE_TY]).toBeCloseTo(10, 4);
    expect(pose.bonesLocal[4 * 6 + BONE_TX]).toBeCloseTo(0, 4);
  });

  it('setSubtree marks an entire chain', () => {
    const skel = makeBranchedSkeleton();
    const mask = new BoneMask(skel.bones.length);
    mask.setSubtree(skel, 3, 1); // 3, 4, 5
    expect(mask.get(3)).toBeCloseTo(1, 2);
    expect(mask.get(4)).toBeCloseTo(1, 2);
    expect(mask.get(5)).toBeCloseTo(1, 2);
    expect(mask.get(1)).toBeCloseTo(0, 2);
    expect(mask.get(2)).toBeCloseTo(0, 2);
  });
});
