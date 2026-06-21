import { describe, expect, it } from 'vitest';
import {
  applyConstraints,
  createSkeleton,
  getBoneWorldTip,
  setLocalRotation,
  solveFabrik,
  solveFK,
  solveTwoBone,
} from '../index.js';
import * as mat3 from '../internal/mat3.js';

/**
 * Two-bone arm: upper (length L1) -> lower (length L2). Tip should reach
 * (targetX, targetY) when target is within reach.
 */
function makeTwoBoneArm(L1 = 10, L2 = 8) {
  const lowerBind = mat3.createIdentity();
  mat3.setTranslation(lowerBind, L1, 0);
  return createSkeleton([
    { name: 'upper', length: L1 },
    { name: 'lower', parent: 'upper', length: L2, bindLocal: lowerBind },
  ]);
}

describe('solveTwoBone', () => {
  it('reaches a point within reach', () => {
    const sk = makeTwoBoneArm(10, 8);
    solveFK(sk);
    solveTwoBone(sk, 0, 1, 12, 5);
    solveFK(sk);
    const tip = new Float32Array(2);
    getBoneWorldTip(sk, 1, tip);
    expect(tip[0]).toBeCloseTo(12, 3);
    expect(tip[1]).toBeCloseTo(5, 3);
  });

  it('clamps to max reach when target is too far', () => {
    const sk = makeTwoBoneArm(10, 8); // max reach 18
    solveFK(sk);
    solveTwoBone(sk, 0, 1, 100, 0);
    solveFK(sk);
    const tip = new Float32Array(2);
    getBoneWorldTip(sk, 1, tip);
    // Fully extended along +X direction toward (100, 0).
    expect(Math.hypot(tip[0]!, tip[1]!)).toBeCloseTo(18, 2);
    // Direction toward target.
    expect(tip[0]).toBeGreaterThan(17);
    expect(Math.abs(tip[1]!)).toBeLessThan(0.5);
  });

  it('respects pole hint for bend direction', () => {
    const sk = makeTwoBoneArm(10, 10);
    solveFK(sk);
    // Target straight ahead but reachable bent.
    solveTwoBone(sk, 0, 1, 15, 0, 0, 1); // pole above
    solveFK(sk);
    // The elbow (lower.world translation) should be above the X axis.
    expect(sk.bones[1]!.world[5]!).toBeGreaterThan(0);

    const sk2 = makeTwoBoneArm(10, 10);
    solveFK(sk2);
    solveTwoBone(sk2, 0, 1, 15, 0, 0, -1); // pole below
    solveFK(sk2);
    expect(sk2.bones[1]!.world[5]!).toBeLessThan(0);
  });

  it('throws when child is not a direct child of parent', () => {
    const sk = createSkeleton([
      { name: 'root' },
      { name: 'a', parent: 'root', length: 5 },
      { name: 'b', parent: 'root', length: 5 },
    ]);
    solveFK(sk);
    expect(() => solveTwoBone(sk, 1, 2, 5, 5)).toThrow(/child\.parent/);
  });

  it('no-ops if either bone has zero length', () => {
    const sk = makeTwoBoneArm(0, 8);
    solveFK(sk);
    // Should not throw or change anything significantly.
    solveTwoBone(sk, 0, 1, 5, 5);
  });
});

describe('solveFabrik', () => {
  function makeChain(lengths: number[]) {
    const descs = [];
    for (let i = 0; i < lengths.length; i++) {
      const bind = mat3.createIdentity();
      if (i > 0) mat3.setTranslation(bind, lengths[i - 1]!, 0);
      descs.push({
        name: `b${i}`,
        parentIndex: i === 0 ? -1 : i - 1,
        length: lengths[i]!,
        bindLocal: bind,
      });
    }
    return createSkeleton(descs);
  }

  it('converges for a 4-bone chain', () => {
    const sk = makeChain([5, 5, 5, 5]);
    solveFK(sk);
    solveFabrik(sk, [0, 1, 2, 3], 8, 6, 20, 1e-4);
    solveFK(sk);
    const tip = new Float32Array(2);
    getBoneWorldTip(sk, 3, tip);
    expect(tip[0]).toBeCloseTo(8, 2);
    expect(tip[1]).toBeCloseTo(6, 2);
  });

  it('stretches toward unreachable targets', () => {
    const sk = makeChain([5, 5, 5]); // max reach 15
    solveFK(sk);
    solveFabrik(sk, [0, 1, 2], 100, 0, 10, 1e-3);
    solveFK(sk);
    const tip = new Float32Array(2);
    getBoneWorldTip(sk, 2, tip);
    expect(Math.hypot(tip[0]!, tip[1]!)).toBeCloseTo(15, 1);
  });

  it('handles chain length < 2 as no-op', () => {
    const sk = makeChain([5]);
    expect(() => solveFabrik(sk, [0], 5, 5, 10, 1e-3)).not.toThrow();
  });

  it('honors iteration budget (does not hang)', () => {
    const sk = makeChain([5, 5, 5, 5, 5, 5]);
    solveFK(sk);
    const t0 = Date.now();
    solveFabrik(sk, [0, 1, 2, 3, 4, 5], 4, 3, 1, 1e-9);
    const t1 = Date.now();
    expect(t1 - t0).toBeLessThan(50); // should be near-instant
  });
});

describe('applyConstraints', () => {
  it('applies a single 2-bone IK constraint', () => {
    const sk = createSkeleton([
      { name: 'upper', length: 10 },
      {
        name: 'lower',
        parent: 'upper',
        length: 8,
        bindLocal: (() => {
          const m = mat3.createIdentity();
          mat3.setTranslation(m, 10, 0);
          return m;
        })(),
      },
      {
        name: 'target',
        bindLocal: (() => {
          const m = mat3.createIdentity();
          mat3.setTranslation(m, 12, 5);
          return m;
        })(),
      },
    ]);
    solveFK(sk);
    applyConstraints(sk, [
      { target: 2, chain: [0, 1], iterations: 1 },
    ]);
    const tip = new Float32Array(2);
    getBoneWorldTip(sk, 1, tip);
    expect(tip[0]).toBeCloseTo(12, 3);
    expect(tip[1]).toBeCloseTo(5, 3);
  });

  it('no-op for empty constraint list', () => {
    const sk = createSkeleton([{ name: 'a' }]);
    expect(() => applyConstraints(sk, [])).not.toThrow();
  });
});

describe('bind matrix invariants', () => {
  it('world * inverseBind = identity in bind pose', () => {
    const sk = createSkeleton([
      { name: 'root' },
      {
        name: 'b',
        parent: 'root',
        bindLocal: (() => {
          const m = mat3.createIdentity();
          mat3.fromTRS(m, 3, 4, 0.5, 1, 1);
          return m;
        })(),
      },
    ]);
    solveFK(sk);
    for (const b of sk.bones) {
      const product = mat3.createIdentity();
      mat3.multiply(product, b.world, b.inverseBind);
      // Should equal identity.
      expect(product[0]).toBeCloseTo(1, 5);
      expect(product[3]).toBeCloseTo(1, 5);
      expect(product[1]).toBeCloseTo(0, 5);
      expect(product[2]).toBeCloseTo(0, 5);
      expect(product[4]).toBeCloseTo(0, 5);
      expect(product[5]).toBeCloseTo(0, 5);
    }
  });

  it('after pose change, getSkinningMatrices yields parent rotation', () => {
    const sk = createSkeleton([
      { name: 'root' },
      { name: 'b', parent: 'root', length: 5 },
    ]);
    setLocalRotation(sk, 1, Math.PI);
    solveFK(sk);
    // identity bindLocal means inverseBind == identity, so skin = world.
    expect(sk.bones[1]!.world[0]).toBeCloseTo(-1, 5);
  });
});
