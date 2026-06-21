import { describe, expect, it } from 'vitest';
import {
  NO_PARENT,
  addBone,
  createSkeleton,
  hitTest,
  removeBone,
  reparentBone,
  solveFK,
} from '../index.js';
import * as mat3 from '../internal/mat3.js';

describe('addBone', () => {
  it('appends a bone and updates topo invariants', () => {
    const sk = createSkeleton([{ name: 'root' }]);
    const idx = addBone(sk, { name: 'child', parentIndex: 0, length: 5 });
    expect(idx).toBe(1);
    expect(sk.bones[1]!.parent).toBe(0);
  });

  it('rejects out-of-range parent', () => {
    const sk = createSkeleton([{ name: 'root' }]);
    expect(() => addBone(sk, { name: 'x', parentIndex: 99 })).toThrow(/out of range/);
  });

  it('adds root bone', () => {
    const sk = createSkeleton([{ name: 'r' }]);
    const idx = addBone(sk, { name: 'r2', parentIndex: NO_PARENT });
    expect(sk.rootIndices).toContain(idx);
  });
});

describe('removeBone', () => {
  it('removes a bone and all descendants', () => {
    const sk = createSkeleton([
      { name: 'root' },
      { name: 'a', parent: 'root' },
      { name: 'aa', parent: 'a' },
      { name: 'b', parent: 'root' },
    ]);
    const aIdx = sk.bones.findIndex((b) => b.name === 'a');
    const remap = new Int32Array(sk.bones.length);
    removeBone(sk, aIdx, remap);
    expect(sk.bones.map((b) => b.name).sort()).toEqual(['b', 'root']);
    expect(remap[aIdx]).toBe(-1);
  });

  it('no-op for out-of-range index', () => {
    const sk = createSkeleton([{ name: 'r' }]);
    const n = removeBone(sk, 99);
    expect(n).toBe(1);
  });
});

describe('reparentBone', () => {
  it('moves a subtree under a new parent', () => {
    const sk = createSkeleton([
      { name: 'root' },
      { name: 'a', parent: 'root' },
      { name: 'b', parent: 'root' },
    ]);
    const aIdx = sk.bones.findIndex((b) => b.name === 'a');
    const bIdx = sk.bones.findIndex((b) => b.name === 'b');
    reparentBone(sk, aIdx, bIdx);
    const newA = sk.bones.find((x) => x.name === 'a')!;
    const newB = sk.bones.findIndex((x) => x.name === 'b');
    expect(newA.parent).toBe(newB);
  });

  it('detects cycles', () => {
    const sk = createSkeleton([
      { name: 'root' },
      { name: 'child', parent: 'root' },
    ]);
    // Try to make root a child of child.
    expect(() => reparentBone(sk, 0, 1)).toThrow(/cycle/);
  });
});

describe('hitTest', () => {
  it('finds the closest bone to a point', () => {
    const lowerBind = mat3.createIdentity();
    mat3.setTranslation(lowerBind, 10, 0);
    const sk = createSkeleton([
      { name: 'upper', length: 10 },
      { name: 'lower', parent: 'upper', length: 8, bindLocal: lowerBind },
    ]);
    solveFK(sk);
    // Point near the middle of the upper bone.
    expect(hitTest(sk, 5, 0.1, 1)).toBe(0);
    // Point near the lower bone.
    expect(hitTest(sk, 14, 0.1, 1)).toBe(1);
    // Point far away — no hit.
    expect(hitTest(sk, 100, 100, 1)).toBe(-1);
  });

  it('handles zero-length bones', () => {
    const sk = createSkeleton([{ name: 'r', length: 0 }]);
    solveFK(sk);
    expect(hitTest(sk, 0, 0, 1)).toBe(0);
    expect(hitTest(sk, 10, 10, 1)).toBe(-1);
  });
});
