/**
 * Unit tests for the animation sampler and the FK pipeline that feeds the
 * SkinnedRenderer. These exercise pure logic (no React, no DOM, no rAF) so
 * they're trivially deterministic.
 *
 * Coverage targets:
 *   - sampleAnimationForBones linearly interpolates rotate / translate /
 *     scale tracks across the playhead and clamps outside [k0.time, kN.time].
 *   - stepped interpolation holds the left keyframe across the entire span.
 *   - bezier falls back to linear (the Canvas-2D MVP behavior).
 *   - computeBoneWorldMatrices applies the sample to bone locals and
 *     produces world matrices that encode the expected rotation.
 *
 * If `sampleAnimationForBones(anim, t)` ever returns wrong values for a
 * matching track target+property, this is the suite that catches it.
 */

import { describe, expect, it } from 'vitest';
import type { AnimationDoc, BoneDoc, CollectionDoc } from '@s2d/document';
import {
  buildCollectionBones,
  computeBoneWorldMatrices,
  sampleAnimationForBones,
  type Mat3,
} from '../render/skinning';

// ---------------------------------------------------------------------------
// Test factories
// ---------------------------------------------------------------------------

function mkBone(
  id: string,
  parentId: string | null,
  position: [number, number] = [0, 0],
  rotation = 0,
): BoneDoc {
  return {
    id,
    name: id,
    parentId,
    collectionId: 'C',
    bind: {
      position,
      rotation,
      scale: [1, 1],
      shear: [0, 0],
    },
    length: 100,
    inheritRotation: true,
    inheritScale: true,
  };
}

function mkCollection(rootBoneIds: string[]): CollectionDoc {
  return {
    id: 'C',
    name: 'C',
    origin: { x: 0, y: 0 },
    rootBoneIds,
    slotIds: [],
    activeAnimationId: null,
    visible: true,
    locked: false,
  };
}

/** Build a one-track rotate animation with two keyframes. */
function rotateAnim(
  boneId: string,
  k0: { time: number; value: number; interp?: 'linear' | 'stepped' | 'bezier' },
  k1: { time: number; value: number; interp?: 'linear' | 'stepped' | 'bezier' },
): AnimationDoc {
  return {
    id: 'A',
    name: 'A',
    collectionId: 'C',
    duration: 2,
    tracks: {
      T1: {
        id: 'T1',
        target: { kind: 'bone', boneId, property: 'rotate' },
        keyframeIds: ['K0', 'K1'],
      },
    },
    keyframes: {
      K0: {
        id: 'K0',
        time: k0.time,
        value: k0.value,
        interpolation: k0.interp ?? 'linear',
      },
      K1: {
        id: 'K1',
        time: k1.time,
        value: k1.value,
        interpolation: k1.interp ?? 'linear',
      },
    },
  };
}

// ---------------------------------------------------------------------------
// sampleAnimationForBones
// ---------------------------------------------------------------------------

describe('sampleAnimationForBones — rotate channel', () => {
  it('linearly interpolates rotate at midpoint t=0.5', () => {
    const anim = rotateAnim('B0', { time: 0, value: 0 }, { time: 1, value: Math.PI / 2 });
    const sample = sampleAnimationForBones(anim, 0.5);
    expect(sample.get('B0')?.rotation).toBeCloseTo(Math.PI / 4, 8);
  });

  it('clamps to first keyframe before t=k0.time', () => {
    const anim = rotateAnim('B0', { time: 0.25, value: 1 }, { time: 1, value: 5 });
    const sample = sampleAnimationForBones(anim, 0);
    expect(sample.get('B0')?.rotation).toBeCloseTo(1, 8);
  });

  it('clamps to last keyframe after t=kN.time', () => {
    const anim = rotateAnim('B0', { time: 0, value: 0 }, { time: 1, value: 3 });
    const sample = sampleAnimationForBones(anim, 10);
    expect(sample.get('B0')?.rotation).toBeCloseTo(3, 8);
  });

  it('returns exact left value at t=k0.time and exact right value at t=k1.time', () => {
    const anim = rotateAnim('B0', { time: 0, value: 0 }, { time: 1, value: Math.PI / 2 });
    expect(sampleAnimationForBones(anim, 0).get('B0')?.rotation).toBeCloseTo(0, 8);
    expect(sampleAnimationForBones(anim, 1).get('B0')?.rotation).toBeCloseTo(Math.PI / 2, 8);
  });

  it('stepped interpolation holds the left keyframe across the entire span', () => {
    const anim = rotateAnim(
      'B0',
      { time: 0, value: 0, interp: 'stepped' },
      { time: 1, value: Math.PI / 2 },
    );
    // At t=0.5 with stepped k0, the value should still be 0 (not PI/4).
    expect(sampleAnimationForBones(anim, 0.5).get('B0')?.rotation).toBeCloseTo(0, 8);
    // At t=0.999 still 0.
    expect(sampleAnimationForBones(anim, 0.999).get('B0')?.rotation).toBeCloseTo(0, 8);
    // At t=1 we land exactly on the right keyframe.
    expect(sampleAnimationForBones(anim, 1).get('B0')?.rotation).toBeCloseTo(Math.PI / 2, 8);
  });

  it('bezier interpolation eases away from the linear midpoint', () => {
    // Phase 1 wired the real Bezier eval; this asserts the curve produces
    // a non-linear result for an asymmetric tangent pair. The exact value
    // is checked separately in skinning.test.ts; here we just want to
    // confirm "not linear" so behavior changes in either direction get
    // flagged.
    const anim: AnimationDoc = {
      id: 'A',
      name: 'A',
      collectionId: 'C',
      duration: 1,
      tracks: {
        T: {
          id: 'T',
          target: { kind: 'bone', boneId: 'B0', property: 'rotate' },
          keyframeIds: ['K0', 'K1'],
        },
      },
      keyframes: {
        K0: {
          id: 'K0',
          time: 0,
          value: 0,
          interpolation: 'bezier',
          outTangent: { dt: 0.5, dv: 0.5 },
        },
        K1: {
          id: 'K1',
          time: 1,
          value: 10,
          interpolation: 'bezier',
          inTangent: { dt: -0.5, dv: -0.5 },
        },
      },
    };
    const v = sampleAnimationForBones(anim, 0.5).get('B0')?.rotation ?? NaN;
    expect(Math.abs(v - 5)).toBeGreaterThan(0.1); // clearly not the linear midpoint
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(10);
  });
});

describe('sampleAnimationForBones — translate channel', () => {
  it('linearly interpolates translateX and translateY independently', () => {
    const anim: AnimationDoc = {
      id: 'A',
      name: 'A',
      collectionId: 'C',
      duration: 1,
      tracks: {
        TX: {
          id: 'TX',
          target: { kind: 'bone', boneId: 'B0', property: 'translateX' },
          keyframeIds: ['KX0', 'KX1'],
        },
        TY: {
          id: 'TY',
          target: { kind: 'bone', boneId: 'B0', property: 'translateY' },
          keyframeIds: ['KY0', 'KY1'],
        },
      },
      keyframes: {
        KX0: { id: 'KX0', time: 0, value: 0, interpolation: 'linear' },
        KX1: { id: 'KX1', time: 1, value: 10, interpolation: 'linear' },
        KY0: { id: 'KY0', time: 0, value: 0, interpolation: 'linear' },
        KY1: { id: 'KY1', time: 1, value: 20, interpolation: 'linear' },
      },
    };
    const s = sampleAnimationForBones(anim, 0.25);
    expect(s.get('B0')?.translate?.x).toBeCloseTo(2.5, 8);
    expect(s.get('B0')?.translate?.y).toBeCloseTo(5, 8);
  });

  it('a single-axis translateX track leaves Y undefined', () => {
    const anim: AnimationDoc = {
      id: 'A',
      name: 'A',
      collectionId: 'C',
      duration: 1,
      tracks: {
        TX: {
          id: 'TX',
          target: { kind: 'bone', boneId: 'B0', property: 'translateX' },
          keyframeIds: ['K0', 'K1'],
        },
      },
      keyframes: {
        K0: { id: 'K0', time: 0, value: 0, interpolation: 'linear' },
        K1: { id: 'K1', time: 1, value: 10, interpolation: 'linear' },
      },
    };
    const s = sampleAnimationForBones(anim, 0.5).get('B0');
    expect(s?.translate?.x).toBeCloseTo(5, 8);
    expect(s?.translate?.y).toBeUndefined();
  });
});

describe('sampleAnimationForBones — scale channel', () => {
  it('linearly interpolates scaleX and scaleY independently', () => {
    const anim: AnimationDoc = {
      id: 'A',
      name: 'A',
      collectionId: 'C',
      duration: 1,
      tracks: {
        SX: {
          id: 'SX',
          target: { kind: 'bone', boneId: 'B0', property: 'scaleX' },
          keyframeIds: ['K0', 'K1'],
        },
        SY: {
          id: 'SY',
          target: { kind: 'bone', boneId: 'B0', property: 'scaleY' },
          keyframeIds: ['M0', 'M1'],
        },
      },
      keyframes: {
        K0: { id: 'K0', time: 0, value: 1, interpolation: 'linear' },
        K1: { id: 'K1', time: 1, value: 2, interpolation: 'linear' },
        M0: { id: 'M0', time: 0, value: 1, interpolation: 'linear' },
        M1: { id: 'M1', time: 1, value: 4, interpolation: 'linear' },
      },
    };
    const s = sampleAnimationForBones(anim, 0.5).get('B0');
    expect(s?.scale?.x).toBeCloseTo(1.5, 8);
    expect(s?.scale?.y).toBeCloseTo(2.5, 8);
  });
});

describe('sampleAnimationForBones — track target filtering', () => {
  it('ignores non-bone tracks', () => {
    const anim: AnimationDoc = {
      id: 'A',
      name: 'A',
      collectionId: null,
      duration: 1,
      tracks: {
        DRAW: {
          id: 'DRAW',
          target: { kind: 'draw-order' },
          keyframeIds: ['K0'],
        },
      },
      keyframes: {
        K0: { id: 'K0', time: 0, value: 0, interpolation: 'linear' },
      },
    };
    expect(sampleAnimationForBones(anim, 0).size).toBe(0);
  });

  it('exact property strings — translateX / translateY / rotate / scaleX / scaleY', () => {
    // Build one track per property using the exact union members; assert
    // that each is reflected in the sample as the expected BoneSample key.
    const anim: AnimationDoc = {
      id: 'A',
      name: 'A',
      collectionId: 'C',
      duration: 1,
      tracks: {},
      keyframes: {},
    };
    const props: Array<'translateX' | 'translateY' | 'rotate' | 'scaleX' | 'scaleY'> = [
      'translateX',
      'translateY',
      'rotate',
      'scaleX',
      'scaleY',
    ];
    props.forEach((prop, i) => {
      const tid = `T${i}`;
      const kid = `K${i}`;
      anim.tracks[tid] = {
        id: tid,
        target: { kind: 'bone', boneId: 'B0', property: prop },
        keyframeIds: [kid],
      };
      anim.keyframes[kid] = {
        id: kid,
        time: 0,
        value: prop === 'rotate' ? Math.PI : prop.startsWith('scale') ? 2 : 7,
        interpolation: 'linear',
      };
    });
    const s = sampleAnimationForBones(anim, 0).get('B0');
    expect(s?.translate?.x).toBe(7);
    expect(s?.translate?.y).toBe(7);
    expect(s?.rotation).toBe(Math.PI);
    expect(s?.scale?.x).toBe(2);
    expect(s?.scale?.y).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// computeBoneWorldMatrices — sample is applied to bone locals
// ---------------------------------------------------------------------------

/** Extract the encoded rotation angle from a 2D affine 3x3. */
function angleOf(m: Mat3): number {
  return Math.atan2(m[1] as number, m[0] as number);
}

describe('computeBoneWorldMatrices — applies sample to bone locals', () => {
  it('rotates a root bone by PI/4 when sampled at the midpoint of a 0→PI/2 rotate track', () => {
    const bones = { B0: mkBone('B0', null, [0, 0], 0) };
    const collection = mkCollection(['B0']);
    const snap = buildCollectionBones(collection, bones);

    const anim = rotateAnim('B0', { time: 0, value: 0 }, { time: 1, value: Math.PI / 2 });
    const sample = sampleAnimationForBones(anim, 0.5);
    const world = computeBoneWorldMatrices(collection, snap, sample);
    const m = world.get('B0');
    expect(m).toBeDefined();
    expect(angleOf(m as Mat3)).toBeCloseTo(Math.PI / 4, 6);
  });

  it('no sample → world == bind (identity for a bone at origin)', () => {
    const bones = { B0: mkBone('B0', null, [0, 0], 0) };
    const collection = mkCollection(['B0']);
    const snap = buildCollectionBones(collection, bones);
    const world = computeBoneWorldMatrices(collection, snap, undefined);
    const m = world.get('B0') as Mat3;
    expect(angleOf(m)).toBeCloseTo(0, 8);
    // Translation should be zero (bind position is (0,0); collection origin is (0,0)).
    expect(m[6]).toBeCloseTo(0, 8);
    expect(m[7]).toBeCloseTo(0, 8);
  });

  it('translate override replaces bind position (absolute, not delta)', () => {
    const bones = { B0: mkBone('B0', null, [100, 0], 0) };
    const collection = mkCollection(['B0']);
    const snap = buildCollectionBones(collection, bones);
    // Sample says B0 is at (50, 25) — should override the bind (100, 0).
    const sample = new Map([['B0', { translate: { x: 50, y: 25 } }]]);
    const world = computeBoneWorldMatrices(collection, snap, sample);
    const m = world.get('B0') as Mat3;
    expect(m[6]).toBeCloseTo(50, 6);
    expect(m[7]).toBeCloseTo(25, 6);
  });

  it('a partial translate (X only) keeps the bind Y', () => {
    const bones = { B0: mkBone('B0', null, [10, 99], 0) };
    const collection = mkCollection(['B0']);
    const snap = buildCollectionBones(collection, bones);
    const sample = new Map([['B0', { translate: { x: 50 } }]]);
    const world = computeBoneWorldMatrices(collection, snap, sample);
    const m = world.get('B0') as Mat3;
    expect(m[6]).toBeCloseTo(50, 6); // overridden
    expect(m[7]).toBeCloseTo(99, 6); // bind preserved
  });
});
