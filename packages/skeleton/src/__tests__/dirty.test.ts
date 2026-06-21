import { describe, expect, it } from 'vitest';
import {
  createSkeleton,
  markDirty,
  setLocalRotation,
  setLocalTranslation,
  solveFK,
} from '../index.js';
import * as mat3 from '../internal/mat3.js';

function chain(n: number) {
  const descs = [];
  for (let i = 0; i < n; i++) {
    const bind = mat3.createIdentity();
    if (i > 0) mat3.setTranslation(bind, 5, 0);
    descs.push({
      name: `b${i}`,
      parentIndex: i === 0 ? -1 : i - 1,
      length: 5,
      bindLocal: bind,
    });
  }
  return createSkeleton(descs);
}

describe('markDirty propagation', () => {
  it('marks the bone and all descendants dirty', () => {
    const sk = chain(5);
    for (const b of sk.bones) b.dirty = false;
    markDirty(sk, 2);
    expect(sk.bones.map((b) => b.dirty)).toEqual([false, false, true, true, true]);
  });

  it('does not mark siblings/ancestors dirty', () => {
    const sk = createSkeleton([
      { name: 'root' },
      { name: 'a', parent: 'root' },
      { name: 'b', parent: 'root' },
      { name: 'aa', parent: 'a' },
    ]);
    for (const b of sk.bones) b.dirty = false;
    markDirty(sk, sk.bones.findIndex((b) => b.name === 'a'));
    expect(sk.bones.find((b) => b.name === 'b')!.dirty).toBe(false);
    expect(sk.bones.find((b) => b.name === 'aa')!.dirty).toBe(true);
    expect(sk.bones.find((b) => b.name === 'root')!.dirty).toBe(false);
  });

  it('out-of-range index is a no-op', () => {
    const sk = chain(3);
    for (const b of sk.bones) b.dirty = false;
    markDirty(sk, 99);
    markDirty(sk, -1);
    expect(sk.bones.every((b) => !b.dirty)).toBe(true);
  });
});

describe('solveFK uses dirty flags', () => {
  it('skips clean bones, recomputes dirty subtrees', () => {
    const sk = chain(4);
    solveFK(sk);
    // Manually corrupt a clean bone's world so we'd detect a recomputation.
    sk.bones[2]!.world[4] = 999;
    // Without marking dirty, solveFK should not touch it.
    solveFK(sk);
    expect(sk.bones[2]!.world[4]).toBe(999);
    // Now dirty bone 1 — bone 2 should be recomputed because its parent
    // (bone 1) was recomputed.
    setLocalTranslation(sk, 1, 5, 0);
    solveFK(sk);
    // Bone 2 world tx should be parent.tx + 5 = 10, not 999.
    expect(sk.bones[2]!.world[4]).toBeCloseTo(10, 4);
  });

  it('force mode recomputes everything', () => {
    const sk = chain(3);
    solveFK(sk);
    sk.bones[1]!.world[4] = 42;
    solveFK(sk, true);
    expect(sk.bones[1]!.world[4]).toBeCloseTo(5, 4);
  });

  it('rotation set marks descendants dirty before next solve', () => {
    const sk = chain(4);
    solveFK(sk);
    setLocalRotation(sk, 1, Math.PI / 4);
    expect(sk.bones[1]!.dirty).toBe(true);
    expect(sk.bones[2]!.dirty).toBe(true);
    expect(sk.bones[3]!.dirty).toBe(true);
    expect(sk.bones[0]!.dirty).toBe(false);
    solveFK(sk);
    expect(sk.bones.every((b) => !b.dirty)).toBe(true);
  });
});
