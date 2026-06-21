import { describe, expect, it } from 'vitest';
import { AnimationSampler } from '../sampler.js';
import { BONE_TX, BONE_TY, Interp, TrackType } from '../types.js';
import { createPose } from '../pose.js';
import { animation, key, makeSkeleton, track } from './fixtures.js';

describe('AnimationSampler', () => {
  it('linearly interpolates bone translation between keyframes', () => {
    const skel = makeSkeleton(1);
    const anim = animation('a', 1000, [
      track(TrackType.BoneTranslate, 0, [
        key(0, [0, 0]),
        key(1000, [100, 200]),
      ]),
    ]);
    const sampler = new AnimationSampler(anim, skel);
    const pose = createPose(skel);

    sampler.sample(0, pose);
    expect(pose.bonesLocal[BONE_TX]).toBeCloseTo(0);
    expect(pose.bonesLocal[BONE_TY]).toBeCloseTo(0);

    sampler.sample(500, pose);
    expect(pose.bonesLocal[BONE_TX]).toBeCloseTo(50);
    expect(pose.bonesLocal[BONE_TY]).toBeCloseTo(100);

    sampler.sample(1000, pose);
    expect(pose.bonesLocal[BONE_TX]).toBeCloseTo(100);
    expect(pose.bonesLocal[BONE_TY]).toBeCloseTo(200);
  });

  it('stepped interpolation holds previous value', () => {
    const skel = makeSkeleton(1);
    const anim = animation('a', 1000, [
      track(TrackType.BoneTranslate, 0, [
        key(0, [10, 20], Interp.Stepped),
        key(1000, [100, 200], Interp.Stepped),
      ]),
    ]);
    const sampler = new AnimationSampler(anim, skel);
    const pose = createPose(skel);
    sampler.sample(999, pose);
    expect(pose.bonesLocal[BONE_TX]).toBeCloseTo(10);
    expect(pose.bonesLocal[BONE_TY]).toBeCloseTo(20);
    sampler.sample(1000, pose);
    expect(pose.bonesLocal[BONE_TX]).toBeCloseTo(100);
  });

  it('sequential and random sampling produce identical poses', () => {
    const skel = makeSkeleton(3);
    const anim = animation('a', 2000, [
      track(TrackType.BoneTranslate, 0, [
        key(0, [0, 0]),
        key(500, [50, 100]),
        key(1500, [200, 80]),
        key(2000, [300, 0]),
      ]),
      track(TrackType.BoneTranslate, 1, [
        key(0, [-10, -10]),
        key(1000, [20, 20]),
        key(2000, [50, 50]),
      ]),
      track(TrackType.BoneTranslate, 2, [
        key(0, [1, 1]),
        key(2000, [1, 1]),
      ]),
    ]);

    const sequential = new AnimationSampler(anim, skel);
    const random = new AnimationSampler(anim, skel);
    const poseSeq = createPose(skel);
    const poseRnd = createPose(skel);

    const sampleTimes = [];
    for (let t = 0; t <= 2000; t += 33) sampleTimes.push(t);
    // Shuffle deterministically for the random sampler.
    const shuffled = [...sampleTimes].sort((a, b) => ((a * 9301 + 49297) % 233280) - ((b * 9301 + 49297) % 233280));

    for (const t of sampleTimes) sequential.sample(t, poseSeq);
    for (const t of shuffled) random.sample(t, poseRnd);

    // Both should converge at the same final time.
    sequential.sample(1234, poseSeq);
    random.sample(1234, poseRnd);
    for (let i = 0; i < poseSeq.bonesLocal.length; i++) {
      expect(poseRnd.bonesLocal[i]).toBeCloseTo(poseSeq.bonesLocal[i] ?? 0, 5);
    }
  });

  it('rotation slerp takes the shortest arc across wrap', () => {
    const skel = makeSkeleton(1);
    const PI = Math.PI;
    const anim = animation('a', 1000, [
      // 170deg -> -170deg should slerp through +-180, not the long way.
      track(TrackType.BoneRotate, 0, [
        key(0, [(170 * PI) / 180]),
        key(1000, [(-170 * PI) / 180]),
      ]),
    ]);
    const sampler = new AnimationSampler(anim, skel);
    const pose = createPose(skel);
    sampler.sample(500, pose);
    // Midpoint should be near 180deg => cos≈-1, sin≈0.
    expect(pose.bonesLocal[2]).toBeCloseTo(-1, 2);
    expect(Math.abs(pose.bonesLocal[3] ?? 0)).toBeLessThan(0.05);
  });

  it('reset() returns cursors to zero', () => {
    const skel = makeSkeleton(1);
    const anim = animation('a', 1000, [
      track(TrackType.BoneTranslate, 0, [key(0, [0, 0]), key(1000, [10, 10])]),
    ]);
    const sampler = new AnimationSampler(anim, skel);
    const pose = createPose(skel);
    sampler.sample(500, pose);
    expect(sampler.cursors[0]).toBe(0);
    sampler.sample(1000, pose);
    sampler.reset();
    expect(sampler.cursors[0]).toBe(0);
  });

  it('emits events when the playhead crosses their time', () => {
    const skel = makeSkeleton(1);
    const anim = animation('a', 1000, [
      track(TrackType.BoneTranslate, 0, [key(0, [0, 0]), key(1000, [1, 1])]),
    ]);
    anim.events.push({ name: 'step', frames: [200, 400, 800] });
    const sampler = new AnimationSampler(anim, skel);
    const pose = createPose(skel);
    const fired: number[] = [];
    sampler.events.on((_name, t) => fired.push(t));
    sampler.sample(0, pose);
    sampler.sample(500, pose);
    expect(fired).toEqual([200, 400]);
    sampler.sample(900, pose);
    expect(fired).toEqual([200, 400, 800]);
  });

  it('zero allocations on repeated sample (smoke test by length stability)', () => {
    const skel = makeSkeleton(5);
    const tracks = [];
    for (let i = 0; i < 5; i++) {
      tracks.push(
        track(TrackType.BoneTranslate, i, [
          key(0, [0, 0]),
          key(500, [10, 20]),
          key(1000, [-5, 15]),
        ]),
      );
    }
    const anim = animation('a', 1000, tracks);
    const sampler = new AnimationSampler(anim, skel);
    const pose = createPose(skel);
    const before = pose.bonesLocal.byteLength;
    for (let i = 0; i < 100; i++) sampler.sample((i * 10) % 1000, pose);
    expect(pose.bonesLocal.byteLength).toBe(before);
    // Cursor count stable.
    expect(sampler.cursors.length).toBe(5);
  });
});
