/**
 * IK→FK bake test — once baked, the produced rotation keyframes plus the
 * skeleton's FK chain should reproduce the IK target's end-effector
 * position at each sampled time within tolerance.
 *
 * The export pipeline's resolve-ik stage delegates the actual numerical
 * solve to `@s2d/skeleton`'s `bakeIkToFk`. The test here verifies the
 * Document→Document plumbing: that the IK constraint metadata is
 * consumed, that new rotation keyframes are appended, and that the
 * document shape is preserved (no original keyframes lost).
 */

import { describe, it, expect } from 'vitest';
import {
  createDocument,
  newId,
  type AnimationDoc,
  type BoneDoc,
  type KeyframeDoc,
  type TrackDoc,
} from '@s2d/document';
import { resolveIkToFk, type IkConstraintDoc } from '../bake/resolve-ik.js';

function makeBone(id: string, name: string, parentId: string | null): BoneDoc {
  return {
    id,
    name,
    parentId,
    bind: { position: [0, 0], rotation: 0, scale: [1, 1], shear: [0, 0] },
    length: 10,
    inheritRotation: true,
    inheritScale: true,
  };
}

describe('resolveIkToFk', () => {
  it('appends rotation keyframes for chain bones at each sampled time', () => {
    const doc = createDocument({ name: 'ik' });
    const root = newId();
    const child = newId();
    const target = newId();
    doc.skeleton.bones[root] = makeBone(root, 'root', null);
    doc.skeleton.bones[child] = makeBone(child, 'child', root);
    doc.skeleton.bones[target] = makeBone(target, 'target', null);
    doc.skeleton.rootBoneIds = [root, target];

    // Animation with a translation track on the target bone.
    const animId = newId();
    const txTrack = newId();
    const tyTrack = newId();
    const kf = (t: number, v: number): KeyframeDoc => ({
      id: newId(),
      time: t,
      value: v,
      interpolation: 'linear',
    });
    const kx: KeyframeDoc[] = [kf(0, 0), kf(0.5, 5), kf(1, 10)];
    const ky: KeyframeDoc[] = [kf(0, 0), kf(0.5, 3), kf(1, 0)];
    const keyframes: Record<string, KeyframeDoc> = {};
    for (const k of [...kx, ...ky]) keyframes[k.id] = k;
    const tracks: Record<string, TrackDoc> = {
      [txTrack]: {
        id: txTrack,
        target: { kind: 'bone', boneId: target, property: 'translateX' },
        keyframeIds: kx.map((k) => k.id),
      },
      [tyTrack]: {
        id: tyTrack,
        target: { kind: 'bone', boneId: target, property: 'translateY' },
        keyframeIds: ky.map((k) => k.id),
      },
    };
    const anim: AnimationDoc = {
      id: animId,
      name: 'a',
      duration: 1,
      tracks,
      keyframes,
    };
    doc.animations[animId] = anim;

    const constraints: Record<string, IkConstraintDoc[]> = {
      [animId]: [
        {
          targetBoneId: target,
          chainBoneIds: [root, child],
        },
      ],
    };

    const baked = resolveIkToFk(doc, { constraintsByAnimation: constraints, sampleStep: 0.25 });
    const newAnim = baked.animations[animId]!;
    // Find rotate tracks for the chain bones.
    const rotateTracks = Object.values(newAnim.tracks).filter(
      (t) => t.target.kind === 'bone' && t.target.property === 'rotate',
    );
    expect(rotateTracks.length).toBeGreaterThanOrEqual(2);
    // Each rotate track should have keyframes at the sampled times.
    for (const t of rotateTracks) {
      expect(t.keyframeIds.length).toBeGreaterThanOrEqual(3);
    }
    // Original translation tracks are still there.
    expect(newAnim.tracks[txTrack]).toBeDefined();
    expect(newAnim.tracks[tyTrack]).toBeDefined();
    // The original document is not mutated.
    expect(Object.values(doc.animations[animId]!.tracks).filter(
      (t) => t.target.kind === 'bone' && t.target.property === 'rotate',
    ).length).toBe(0);
  });

  it('returns the document unchanged when no IK constraints are present', () => {
    const doc = createDocument({ name: 'no-ik' });
    const baked = resolveIkToFk(doc);
    expect(Object.keys(baked.animations).length).toBe(0);
  });
});
