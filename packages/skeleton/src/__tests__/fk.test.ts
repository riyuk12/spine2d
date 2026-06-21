import { describe, expect, it } from 'vitest';
import {
  NO_PARENT,
  SKINNING_FLOATS_PER_BONE,
  createSkeleton,
  getBoneWorldPosition,
  getBoneWorldTip,
  getSkinningMatrices,
  resetToBindPose,
  setLocalRotation,
  setLocalTranslation,
  solveFK,
} from '../index.js';
import * as mat3 from '../internal/mat3.js';

/**
 * Build a simple 3-bone arm rig:
 *   root (at origin) -> upper (length 10, translated +X by 0)
 *     -> lower (length 8, translated +X by 10 in upper-local space)
 *       -> hand (length 2, translated +X by 8 in lower-local space)
 *
 * Bind pose is a straight horizontal arm along +X.
 */
function makeArm() {
  const upperBind = mat3.createIdentity();
  const lowerBind = mat3.createIdentity();
  mat3.setTranslation(lowerBind, 10, 0);
  const handBind = mat3.createIdentity();
  mat3.setTranslation(handBind, 8, 0);
  return createSkeleton([
    { name: 'root', length: 0 },
    { name: 'upper', parent: 'root', length: 10, bindLocal: upperBind },
    { name: 'lower', parent: 'upper', length: 8, bindLocal: lowerBind },
    { name: 'hand', parent: 'lower', length: 2, bindLocal: handBind },
  ]);
}

describe('createSkeleton', () => {
  it('places bones in topological order regardless of input order', () => {
    // Insert child before parent in the input list.
    const sk = createSkeleton([
      { name: 'leaf', parent: 'mid' },
      { name: 'mid', parent: 'root' },
      { name: 'root' },
    ]);
    expect(sk.bones.map((b) => b.name)).toEqual(['root', 'mid', 'leaf']);
    // Every bone's parent index is < its own index.
    sk.bones.forEach((b, i) => {
      if (b.parent !== NO_PARENT) expect(b.parent).toBeLessThan(i);
    });
  });

  it('rejects duplicate names', () => {
    expect(() =>
      createSkeleton([{ name: 'a' }, { name: 'a' }]),
    ).toThrow(/duplicate/);
  });

  it('rejects unknown parent', () => {
    expect(() =>
      createSkeleton([{ name: 'a', parent: 'ghost' }]),
    ).toThrow(/unknown parent/);
  });

  it('rejects cycle', () => {
    expect(() =>
      createSkeleton([
        { name: 'a', parentIndex: 1 },
        { name: 'b', parentIndex: 0 },
      ]),
    ).toThrow(/cycle/);
  });

  it('rejects self-parent', () => {
    expect(() =>
      createSkeleton([{ name: 'a', parentIndex: 0 }]),
    ).toThrow(/own parent/);
  });

  it('returns empty skeleton for empty input', () => {
    const sk = createSkeleton([]);
    expect(sk.bones).toEqual([]);
    expect(sk.rootIndices).toEqual([]);
  });

  it('handles parentIndex out-of-range', () => {
    expect(() => createSkeleton([{ name: 'a', parentIndex: 99 }])).toThrow(/out-of-range/);
  });
});

describe('FK solve — hand-computed values', () => {
  it('arm in bind pose: hand tip at (20, 0)', () => {
    const sk = makeArm();
    solveFK(sk);
    const handIdx = sk.bones.findIndex((b) => b.name === 'hand')!;
    const tip = new Float32Array(2);
    getBoneWorldTip(sk, handIdx, tip);
    expect(tip[0]).toBeCloseTo(20, 5);
    expect(tip[1]).toBeCloseTo(0, 5);
  });

  it('rotate upper by +90deg pivots whole arm to +Y', () => {
    const sk = makeArm();
    const upperIdx = sk.bones.findIndex((b) => b.name === 'upper')!;
    setLocalRotation(sk, upperIdx, Math.PI / 2);
    solveFK(sk);
    const handIdx = sk.bones.findIndex((b) => b.name === 'hand')!;
    const pos = new Float32Array(2);
    const tip = new Float32Array(2);
    getBoneWorldPosition(sk, handIdx, pos);
    getBoneWorldTip(sk, handIdx, tip);
    // Hand origin should be at (0, 18) — 10 up to lower, 8 up to hand.
    expect(pos[0]).toBeCloseTo(0, 4);
    expect(pos[1]).toBeCloseTo(18, 4);
    // Tip at (0, 20).
    expect(tip[0]).toBeCloseTo(0, 4);
    expect(tip[1]).toBeCloseTo(20, 4);
  });

  it('translate root translates whole tree', () => {
    const sk = makeArm();
    const rootIdx = sk.bones.findIndex((b) => b.name === 'root')!;
    setLocalTranslation(sk, rootIdx, 5, -3);
    solveFK(sk);
    const handIdx = sk.bones.findIndex((b) => b.name === 'hand')!;
    const tip = new Float32Array(2);
    getBoneWorldTip(sk, handIdx, tip);
    expect(tip[0]).toBeCloseTo(25, 4);
    expect(tip[1]).toBeCloseTo(-3, 4);
  });
});

describe('FK is a single forward pass', () => {
  it('all bones become clean after solveFK', () => {
    const sk = makeArm();
    for (const b of sk.bones) b.dirty = true;
    solveFK(sk);
    expect(sk.bones.every((b) => !b.dirty)).toBe(true);
  });
});

describe('getSkinningMatrices', () => {
  it('bind pose produces identity-like skinning matrices', () => {
    const sk = makeArm();
    solveFK(sk);
    const out = new Float32Array(sk.bones.length * SKINNING_FLOATS_PER_BONE);
    getSkinningMatrices(sk, out);
    for (let i = 0; i < sk.bones.length; i++) {
      const off = i * SKINNING_FLOATS_PER_BONE;
      // a, d ~ 1; b, c, tx, ty ~ 0.
      expect(out[off + 0]).toBeCloseTo(1, 5);
      expect(out[off + 3]).toBeCloseTo(1, 5);
      expect(out[off + 1]).toBeCloseTo(0, 5);
      expect(out[off + 2]).toBeCloseTo(0, 5);
      expect(out[off + 4]).toBeCloseTo(0, 5);
      expect(out[off + 5]).toBeCloseTo(0, 5);
      // Padding always zero.
      expect(out[off + 6]).toBe(0);
      expect(out[off + 7]).toBe(0);
    }
  });

  it('rotated bone produces non-identity skinning matrix', () => {
    const sk = makeArm();
    const upperIdx = sk.bones.findIndex((b) => b.name === 'upper')!;
    setLocalRotation(sk, upperIdx, Math.PI / 2);
    solveFK(sk);
    const out = new Float32Array(sk.bones.length * SKINNING_FLOATS_PER_BONE);
    getSkinningMatrices(sk, out);
    const off = upperIdx * SKINNING_FLOATS_PER_BONE;
    // 90deg rotation => a ~ 0, b ~ 1.
    expect(out[off + 0]).toBeCloseTo(0, 5);
    expect(out[off + 1]).toBeCloseTo(1, 5);
  });

  it('throws when out is too small', () => {
    const sk = makeArm();
    solveFK(sk);
    expect(() => getSkinningMatrices(sk, new Float32Array(4))).toThrow(/too small/);
  });
});

describe('resetToBindPose', () => {
  it('restores locals to bindLocal and runs FK', () => {
    const sk = makeArm();
    const upperIdx = sk.bones.findIndex((b) => b.name === 'upper')!;
    setLocalRotation(sk, upperIdx, 1.2);
    solveFK(sk);
    resetToBindPose(sk);
    const tip = new Float32Array(2);
    const handIdx = sk.bones.findIndex((b) => b.name === 'hand')!;
    getBoneWorldTip(sk, handIdx, tip);
    expect(tip[0]).toBeCloseTo(20, 5);
    expect(tip[1]).toBeCloseTo(0, 5);
  });
});
