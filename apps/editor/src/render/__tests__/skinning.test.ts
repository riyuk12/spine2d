/**
 * Unit tests for the Canvas-2D skinned renderer's math layer.
 *
 * These are standard `vitest` tests; the editor app does not yet have a
 * vitest config of its own, but the conventions match every other package
 * (`packages/<pkg>/vitest.config.ts`) so wiring is a one-liner when needed.
 */

import { describe, expect, it } from 'vitest';
import type { BoneDoc, CollectionDoc, IkConstraintDoc, VertexWeights } from '@s2d/document';
import {
  buildCollectionBones,
  computeBindInverses,
  computeBoneWorldMatrices,
  deformVertex,
  sampleAnimationForBones,
  solveCollectionPose,
  type Mat3,
} from '../skinning';

function mkBone(
  id: string,
  parentId: string | null,
  position: [number, number],
  rotation = 0,
  scale: [number, number] = [1, 1],
  length = 100,
): BoneDoc {
  return {
    id,
    name: id,
    parentId,
    collectionId: 'C',
    bind: {
      position,
      rotation,
      scale,
      shear: [0, 0],
    },
    length,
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

describe('skinning — deformVertex', () => {
  it('100% weight on bone 1 → vertex follows bone 1', () => {
    // Bone 0 at origin, bone 1 at (10, 0). Rotate bone 1 by +90° as the
    // animated pose.
    const bones = {
      B0: mkBone('B0', null, [0, 0]),
      B1: mkBone('B1', null, [10, 0]),
    };
    const collection = mkCollection(['B0', 'B1']);
    const snap = buildCollectionBones(collection, bones);
    const bindInv = computeBindInverses(collection, snap);

    // Animated world transforms: B1 keeps its bind translate of (10, 0)
    // and gains a +90° rotation. Translate values are absolute (override
    // semantics, matching insertKeyframes which writes bone.bind.position).
    const world = computeBoneWorldMatrices(collection, snap, new Map([
      ['B1', { translate: { x: 10, y: 0 }, rotation: Math.PI / 2 }],
    ]));

    // Vertex sits at (10, 0) in bind/rest-mesh-space — same position as B1's
    // bind origin. With 100% weight on B1 the deformed position should be
    // exactly B1's animated world origin (10, 0).
    const w: VertexWeights = { boneIds: ['B1'], weights: [1] };
    const [x, y] = deformVertex(10, 0, w, world as Map<string, Mat3>, bindInv as Map<string, Mat3>);

    expect(x).toBeCloseTo(10, 6);
    expect(y).toBeCloseTo(0, 6);

    // Now move the vertex to (15, 0): in B1's bind-local space that's (5,0).
    // After +90° rotation around B1's origin, it should land at (10, 5).
    const [x2, y2] = deformVertex(15, 0, w, world as Map<string, Mat3>, bindInv as Map<string, Mat3>);
    expect(x2).toBeCloseTo(10, 6);
    expect(y2).toBeCloseTo(5, 6);
  });

  it('50/50 weights between two bones → midpoint of each bone\'s transform', () => {
    const bones = {
      B0: mkBone('B0', null, [0, 0]),
      B1: mkBone('B1', null, [10, 0]),
    };
    const collection = mkCollection(['B0', 'B1']);
    const snap = buildCollectionBones(collection, bones);
    const bindInv = computeBindInverses(collection, snap);

    // Animate: B0 ends at (0,10), B1 ends at (10,-10) — absolute pose values.
    const world = computeBoneWorldMatrices(collection, snap, new Map([
      ['B0', { translate: { x: 0, y: 10 } }],
      ['B1', { translate: { x: 10, y: -10 } }],
    ]));

    // Vertex at the midpoint of both bones' bind positions: (5, 0).
    const w: VertexWeights = { boneIds: ['B0', 'B1'], weights: [0.5, 0.5] };
    const [x, y] = deformVertex(5, 0, w, world as Map<string, Mat3>, bindInv as Map<string, Mat3>);

    // B0 transforms (5,0) → (5,10). B1 transforms (5,0) → (5,-10).
    // 50/50 midpoint = (5, 0).
    expect(x).toBeCloseTo(5, 6);
    expect(y).toBeCloseTo(0, 6);

    // Shift the animation: B0 stays at bind (0,0), B1 ends at (10,20)
    // (absolute pose). The midpoint of (5,0) and (5,20) is (5,10).
    const world2 = computeBoneWorldMatrices(collection, snap, new Map([
      ['B1', { translate: { x: 10, y: 20 } }],
    ]));
    const [x2, y2] = deformVertex(5, 0, w, world2 as Map<string, Mat3>, bindInv as Map<string, Mat3>);
    expect(x2).toBeCloseTo(5, 6);
    expect(y2).toBeCloseTo(10, 6);
  });

  it('empty animation → vertex stays at bind position', () => {
    const bones = {
      B0: mkBone('B0', null, [0, 0]),
      B1: mkBone('B1', 'B0', [10, 0]),
    };
    const collection = mkCollection(['B0']);
    const snap = buildCollectionBones(collection, bones);
    const bindInv = computeBindInverses(collection, snap);
    // No animation sample → bind == world.
    const world = computeBoneWorldMatrices(collection, snap, undefined);

    const w: VertexWeights = { boneIds: ['B1'], weights: [1] };
    // Vertex at (12, 3) in mesh-rest-space.
    const [x, y] = deformVertex(12, 3, w, world as Map<string, Mat3>, bindInv as Map<string, Mat3>);

    // With no animation, (W * Binv) should be identity for every bone, so
    // the vertex stays exactly where it was.
    expect(x).toBeCloseTo(12, 6);
    expect(y).toBeCloseTo(3, 6);
  });
});

describe('skinning — sampleAnimationForBones', () => {
  it('returns empty map for an animation with no bone tracks', () => {
    const out = sampleAnimationForBones(
      {
        id: 'A',
        name: 'A',
        collectionId: 'C',
        duration: 1,
        tracks: {},
        keyframes: {},
      },
      0,
    );
    expect(out.size).toBe(0);
  });

  it('linearly interpolates a translateX track', () => {
    const sample = sampleAnimationForBones(
      {
        id: 'A',
        name: 'A',
        collectionId: 'C',
        duration: 1,
        tracks: {
          T1: {
            id: 'T1',
            target: { kind: 'bone', boneId: 'B0', property: 'translateX' },
            keyframeIds: ['K0', 'K1'],
          },
        },
        keyframes: {
          K0: { id: 'K0', time: 0, value: 0, interpolation: 'linear' },
          K1: { id: 'K1', time: 1, value: 10, interpolation: 'linear' },
        },
      },
      0.5,
    );

    expect(sample.get('B0')?.translate?.x).toBeCloseTo(5, 6);
  });

  it('symmetric bezier ease-in-out matches linear at the midpoint', () => {
    // Bezier with P1=(0.5,0) P2=(0.5,1) is a classic ease-in-out and
    // crosses (0.5, 0.5) by symmetry — same result as linear at t=0.5.
    const anim = {
      id: 'A',
      name: 'A',
      collectionId: 'C',
      duration: 1,
      tracks: {
        T1: {
          id: 'T1',
          target: { kind: 'bone' as const, boneId: 'B0', property: 'translateX' as const },
          keyframeIds: ['K0', 'K1'],
        },
      },
      keyframes: {
        K0: {
          id: 'K0',
          time: 0,
          value: 0,
          interpolation: 'bezier' as const,
          outTangent: { dt: 0.5, dv: 0 },
        },
        K1: {
          id: 'K1',
          time: 1,
          value: 10,
          interpolation: 'linear' as const,
          inTangent: { dt: 0.5, dv: 0 },
        },
      },
    };
    const s = sampleAnimationForBones(anim, 0.5);
    expect(s.get('B0')?.translate?.x).toBeCloseTo(5, 4);
  });

  it('asymmetric bezier produces an eased value different from linear', () => {
    // Bezier with P1=(0,0) P2=(1,0) (= P1=(0,0), P2=(1,0)) holds low then
    // snaps to the end — clearly different from linear at the midpoint.
    const anim = {
      id: 'A',
      name: 'A',
      collectionId: 'C',
      duration: 1,
      tracks: {
        T1: {
          id: 'T1',
          target: { kind: 'bone' as const, boneId: 'B0', property: 'translateX' as const },
          keyframeIds: ['K0', 'K1'],
        },
      },
      keyframes: {
        K0: {
          id: 'K0',
          time: 0,
          value: 0,
          interpolation: 'bezier' as const,
          outTangent: { dt: 0, dv: 0 },
        },
        K1: {
          id: 'K1',
          time: 1,
          value: 10,
          interpolation: 'linear' as const,
          inTangent: { dt: 0, dv: -1 },
        },
      },
    };
    const s = sampleAnimationForBones(anim, 0.5);
    const v = s.get('B0')?.translate?.x ?? NaN;
    // bezier(0,0,1,0) at t=0.5 evaluates to ~0.5 on the X solve but maps to
    // a y < 0.5 because both control points sit at y=0 → curve dips low,
    // crosses to 1 only near the end.
    expect(v).toBeLessThan(5);
    expect(v).toBeGreaterThan(0);
  });

  it('falls back to linear when bezier tangents are missing', () => {
    const anim = {
      id: 'A',
      name: 'A',
      collectionId: 'C',
      duration: 1,
      tracks: {
        T1: {
          id: 'T1',
          target: { kind: 'bone' as const, boneId: 'B0', property: 'translateX' as const },
          keyframeIds: ['K0', 'K1'],
        },
      },
      keyframes: {
        // interpolation says bezier but no tangents provided → linear fallback.
        K0: { id: 'K0', time: 0, value: 0, interpolation: 'bezier' as const },
        K1: { id: 'K1', time: 1, value: 10, interpolation: 'linear' as const },
      },
    };
    const s = sampleAnimationForBones(anim, 0.5);
    expect(s.get('B0')?.translate?.x).toBeCloseTo(5, 6);
  });
});

// ---------------------------------------------------------------------------
// solveCollectionPose — 2-bone IK preview
// ---------------------------------------------------------------------------

/**
 * Build a 2-bone chain laid out horizontally: parent at origin reaching +X,
 * child at (length, 0) also reaching +X. Plus a separate "target" bone whose
 * world translation the chain should reach.
 */
function mkTwoBoneRig(): {
  collection: CollectionDoc;
  bones: Record<string, BoneDoc>;
} {
  const collection = mkCollection(['P', 'TGT']);
  const bones: Record<string, BoneDoc> = {
    // Chain root at origin, length=10, points along +X.
    P: mkBone('P', null, [0, 0], 0, [1, 1], 10),
    // Chain child, parented to P, offset by P's length along +X (typical rig).
    C: mkBone('C', 'P', [10, 0], 0, [1, 1], 10),
    // Standalone target bone that the chain reaches toward.
    TGT: mkBone('TGT', null, [10, 10], 0, [1, 1], 0),
  };
  return { collection, bones };
}

function mkIkConstraint(opts: Partial<IkConstraintDoc> & {
  chain: string[];
  targetBoneId: string;
}): IkConstraintDoc {
  return {
    id: opts.id ?? 'IK1',
    name: opts.name ?? 'ik',
    chain: opts.chain,
    targetBoneId: opts.targetBoneId,
    mix: opts.mix ?? 1,
    iterations: opts.iterations ?? 10,
    ...(opts.poleBoneId !== undefined ? { poleBoneId: opts.poleBoneId } : {}),
    ...(opts.tolerance !== undefined ? { tolerance: opts.tolerance } : {}),
  };
}

describe('solveCollectionPose — 2-bone IK', () => {
  it('with no constraints, returns the same pose as pure FK', () => {
    const { collection, bones } = mkTwoBoneRig();
    const snap = buildCollectionBones(collection, bones);
    const fk = computeBoneWorldMatrices(collection, snap, undefined);
    const ik = solveCollectionPose(collection, snap, undefined, []);
    for (const id of ['P', 'C', 'TGT'] as const) {
      const a = fk.get(id)!;
      const b = ik.get(id)!;
      for (let i = 0; i < 9; i++) {
        expect(b[i]).toBeCloseTo(a[i] as number, 6);
      }
    }
  });

  it('mix=1 with target above end-effector bends the chain up', () => {
    const { collection, bones } = mkTwoBoneRig();
    const snap = buildCollectionBones(collection, bones);
    // Target at (10, 10) — needs a bent chain.
    const ik = solveCollectionPose(collection, snap, undefined, [
      mkIkConstraint({ chain: ['P', 'C'], targetBoneId: 'TGT', mix: 1 }),
    ]);
    // The end-effector tip = C's world origin + C.length along C's local +X.
    // For this rig the chain root (P) doesn't translate, so C's world origin
    // also stays at (10, 0); only its rotation changes — landing the tip
    // on the target.
    const c = ik.get('C')!;
    const a = c[0] as number;
    const b = c[1] as number;
    const cx = c[6] as number;
    const cy = c[7] as number;
    const tipX = cx + a * 10;
    const tipY = cy + b * 10;
    expect(tipX).toBeCloseTo(10, 2);
    expect(tipY).toBeCloseTo(10, 2);
    // C's world rotation should be ~90° upward, not 0.
    const rot = Math.atan2(b, a);
    expect(Math.abs(rot - Math.PI / 2)).toBeLessThan(0.01);
  });

  it('mix=0 leaves the FK pose unchanged', () => {
    const { collection, bones } = mkTwoBoneRig();
    const snap = buildCollectionBones(collection, bones);
    const fk = computeBoneWorldMatrices(collection, snap, undefined);
    const ik = solveCollectionPose(collection, snap, undefined, [
      mkIkConstraint({ chain: ['P', 'C'], targetBoneId: 'TGT', mix: 0 }),
    ]);
    for (const id of ['P', 'C'] as const) {
      const a = fk.get(id)!;
      const b = ik.get(id)!;
      for (let i = 0; i < 9; i++) {
        expect(b[i]).toBeCloseTo(a[i] as number, 6);
      }
    }
  });

  it('mix=0.5 produces a pose strictly between FK and full IK', () => {
    const { collection, bones } = mkTwoBoneRig();
    const snap = buildCollectionBones(collection, bones);
    const fk = computeBoneWorldMatrices(collection, snap, undefined);
    const full = solveCollectionPose(collection, snap, undefined, [
      mkIkConstraint({ chain: ['P', 'C'], targetBoneId: 'TGT', mix: 1 }),
    ]);
    const half = solveCollectionPose(collection, snap, undefined, [
      mkIkConstraint({ chain: ['P', 'C'], targetBoneId: 'TGT', mix: 0.5 }),
    ]);
    // Compare C's world rotation. FK = 0 rad; full IK = π/2; half should
    // land somewhere strictly between.
    const rotOf = (m: Mat3): number => Math.atan2(m[1] as number, m[0] as number);
    const fkRot = rotOf(fk.get('C')!);
    const fullRot = rotOf(full.get('C')!);
    const halfRot = rotOf(half.get('C')!);
    expect(fkRot).toBeCloseTo(0, 6);
    expect(fullRot).toBeGreaterThan(0.1);
    expect(halfRot).toBeGreaterThan(fkRot);
    expect(halfRot).toBeLessThan(fullRot);
  });

  it('unreachable target → chain extends fully toward it without exceeding reach', () => {
    const { collection, bones } = mkTwoBoneRig();
    // Move target far out of reach (chain max reach = 20).
    bones.TGT!.bind.position = [50, 0];
    const snap = buildCollectionBones(collection, bones);
    const ik = solveCollectionPose(collection, snap, undefined, [
      mkIkConstraint({ chain: ['P', 'C'], targetBoneId: 'TGT', mix: 1 }),
    ]);
    // The tip should land on the boundary of max reach (= 20 units along +X
    // from the chain root at origin), not on the unreachable target.
    const c = ik.get('C')!;
    const tipX = (c[6] as number) + (c[0] as number) * 10;
    const tipY = (c[7] as number) + (c[1] as number) * 10;
    expect(tipX).toBeCloseTo(20, 3);
    expect(tipY).toBeCloseTo(0, 3);
  });

  it('constraint with chain bones outside the collection is silently skipped', () => {
    const { collection, bones } = mkTwoBoneRig();
    const snap = buildCollectionBones(collection, bones);
    const fk = computeBoneWorldMatrices(collection, snap, undefined);
    // Reference a bone that doesn't exist in the rig.
    const ik = solveCollectionPose(collection, snap, undefined, [
      mkIkConstraint({ chain: ['P', 'NOT_THERE'], targetBoneId: 'TGT', mix: 1 }),
    ]);
    for (const id of ['P', 'C'] as const) {
      const a = fk.get(id)!;
      const b = ik.get(id)!;
      for (let i = 0; i < 9; i++) {
        expect(b[i]).toBeCloseTo(a[i] as number, 6);
      }
    }
  });

  it('chain length 3 routes through FABRIK and reaches the target', () => {
    const collection = mkCollection(['A', 'TGT']);
    const bones: Record<string, BoneDoc> = {
      A: mkBone('A', null, [0, 0], 0, [1, 1], 5),
      B: mkBone('B', 'A', [5, 0], 0, [1, 1], 5),
      D: mkBone('D', 'B', [5, 0], 0, [1, 1], 5),
      // Target inside the chain's max reach (= 15) so FABRIK can converge.
      TGT: mkBone('TGT', null, [0, 12], 0, [1, 1], 0),
    };
    const snap = buildCollectionBones(collection, bones);
    const ik = solveCollectionPose(collection, snap, undefined, [
      mkIkConstraint({
        chain: ['A', 'B', 'D'],
        targetBoneId: 'TGT',
        mix: 1,
        iterations: 30,
        tolerance: 1e-4,
      }),
    ]);
    // Recover the tip: chain[m-1] = D; tip = D.world.origin + D.length·D's world +X.
    const d = ik.get('D')!;
    const tipX = (d[6] as number) + (d[0] as number) * 5;
    const tipY = (d[7] as number) + (d[1] as number) * 5;
    expect(tipX).toBeCloseTo(0, 1);
    expect(tipY).toBeCloseTo(12, 1);
  });

  it('FABRIK fully stretches when the target is out of reach', () => {
    const collection = mkCollection(['A']);
    const bones: Record<string, BoneDoc> = {
      A: mkBone('A', null, [0, 0], 0, [1, 1], 5),
      B: mkBone('B', 'A', [5, 0], 0, [1, 1], 5),
      D: mkBone('D', 'B', [5, 0], 0, [1, 1], 5),
      // Total reach = 15; target at 100 is unreachable.
      TGT: mkBone('TGT', null, [100, 0], 0, [1, 1], 0),
    };
    const snap = buildCollectionBones(collection, bones);
    const ik = solveCollectionPose(collection, snap, undefined, [
      mkIkConstraint({ chain: ['A', 'B', 'D'], targetBoneId: 'TGT', mix: 1 }),
    ]);
    // Chain should be straight along +X with tip at (15, 0).
    const d = ik.get('D')!;
    const tipX = (d[6] as number) + (d[0] as number) * 5;
    const tipY = (d[7] as number) + (d[1] as number) * 5;
    expect(tipX).toBeCloseTo(15, 3);
    expect(tipY).toBeCloseTo(0, 3);
  });

  it('FABRIK chain of length 4 still converges', () => {
    const collection = mkCollection(['A']);
    const bones: Record<string, BoneDoc> = {
      A: mkBone('A', null, [0, 0], 0, [1, 1], 5),
      B: mkBone('B', 'A', [5, 0], 0, [1, 1], 5),
      D: mkBone('D', 'B', [5, 0], 0, [1, 1], 5),
      E: mkBone('E', 'D', [5, 0], 0, [1, 1], 5),
      TGT: mkBone('TGT', null, [10, 10], 0, [1, 1], 0),
    };
    const snap = buildCollectionBones(collection, bones);
    const ik = solveCollectionPose(collection, snap, undefined, [
      mkIkConstraint({
        chain: ['A', 'B', 'D', 'E'],
        targetBoneId: 'TGT',
        mix: 1,
        iterations: 30,
        tolerance: 1e-4,
      }),
    ]);
    const e = ik.get('E')!;
    const tipX = (e[6] as number) + (e[0] as number) * 5;
    const tipY = (e[7] as number) + (e[1] as number) * 5;
    expect(tipX).toBeCloseTo(10, 1);
    expect(tipY).toBeCloseTo(10, 1);
  });

  it('FABRIK rejects a chain that breaks parent-child contiguity', () => {
    const collection = mkCollection(['A', 'D', 'TGT']);
    const bones: Record<string, BoneDoc> = {
      A: mkBone('A', null, [0, 0], 0, [1, 1], 5),
      B: mkBone('B', 'A', [5, 0], 0, [1, 1], 5),
      // D is NOT a child of B — chain ['A','B','D'] is invalid.
      D: mkBone('D', null, [10, 0], 0, [1, 1], 5),
      TGT: mkBone('TGT', null, [10, 10], 0, [1, 1], 0),
    };
    const snap = buildCollectionBones(collection, bones);
    const fk = computeBoneWorldMatrices(collection, snap, undefined);
    const ik = solveCollectionPose(collection, snap, undefined, [
      mkIkConstraint({ chain: ['A', 'B', 'D'], targetBoneId: 'TGT', mix: 1 }),
    ]);
    // Pose unchanged because the chain is rejected.
    for (const id of ['A', 'B', 'D'] as const) {
      const a = fk.get(id)!;
      const b = ik.get(id)!;
      for (let i = 0; i < 9; i++) {
        expect(b[i]).toBeCloseTo(a[i] as number, 6);
      }
    }
  });

  it('FABRIK respects mix — 0 leaves FK pose, partial blends', () => {
    const collection = mkCollection(['A']);
    const bones: Record<string, BoneDoc> = {
      A: mkBone('A', null, [0, 0], 0, [1, 1], 5),
      B: mkBone('B', 'A', [5, 0], 0, [1, 1], 5),
      D: mkBone('D', 'B', [5, 0], 0, [1, 1], 5),
      TGT: mkBone('TGT', null, [0, 12], 0, [1, 1], 0),
    };
    const snap = buildCollectionBones(collection, bones);
    const fk = computeBoneWorldMatrices(collection, snap, undefined);
    const zero = solveCollectionPose(collection, snap, undefined, [
      mkIkConstraint({ chain: ['A', 'B', 'D'], targetBoneId: 'TGT', mix: 0 }),
    ]);
    const half = solveCollectionPose(collection, snap, undefined, [
      mkIkConstraint({ chain: ['A', 'B', 'D'], targetBoneId: 'TGT', mix: 0.5 }),
    ]);
    // mix=0 → identical to FK.
    for (const id of ['A', 'B', 'D'] as const) {
      const f = fk.get(id)!;
      const z = zero.get(id)!;
      for (let i = 0; i < 9; i++) {
        expect(z[i]).toBeCloseTo(f[i] as number, 5);
      }
    }
    // mix=0.5 → strictly different from FK on the root's rotation.
    const fkRot = Math.atan2(fk.get('A')![1] as number, fk.get('A')![0] as number);
    const halfRot = Math.atan2(half.get('A')![1] as number, half.get('A')![0] as number);
    expect(Math.abs(halfRot - fkRot)).toBeGreaterThan(0.05);
  });

  it('descendants of the chain follow the IK-resolved pose', () => {
    const collection = mkCollection(['P', 'TGT']);
    const bones: Record<string, BoneDoc> = {
      P: mkBone('P', null, [0, 0], 0, [1, 1], 10),
      C: mkBone('C', 'P', [10, 0], 0, [1, 1], 10),
      // Grandchild parented to C — should track the IK-resolved C.
      GC: mkBone('GC', 'C', [10, 0], 0, [1, 1], 0),
      TGT: mkBone('TGT', null, [10, 10], 0, [1, 1], 0),
    };
    const snap = buildCollectionBones(collection, bones);
    const fk = computeBoneWorldMatrices(collection, snap, undefined);
    const ik = solveCollectionPose(collection, snap, undefined, [
      mkIkConstraint({ chain: ['P', 'C'], targetBoneId: 'TGT', mix: 1 }),
    ]);
    const fkGC = fk.get('GC')!;
    const ikGC = ik.get('GC')!;
    // FK puts GC at (20, 0) — the original straight-line end. IK should
    // move it close to the target (10, 10).
    expect(fkGC[7]).toBeCloseTo(0, 3);
    expect(ikGC[6]).toBeCloseTo(10, 2);
    expect(ikGC[7]).toBeCloseTo(10, 2);
  });
});
