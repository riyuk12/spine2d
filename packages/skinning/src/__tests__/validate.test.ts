import { describe, expect, it } from 'vitest';

import {
  INFLUENCES_PER_VERTEX,
  WEIGHT_UNORM_MAX,
  type SkinBinding,
} from '../types.js';
import { validateBinding } from '../validate.js';

function makeBinding(opts: {
  vertexCount: number;
  boneIndices: number[];
  weights: number[];
}): SkinBinding {
  return {
    meshId: 'm',
    vertexCount: opts.vertexCount,
    boneIndices: new Uint8Array(opts.boneIndices),
    weights: new Uint8Array(opts.weights),
  };
}

describe('validateBinding', () => {
  it('returns no errors for a valid binding', () => {
    const bind = makeBinding({
      vertexCount: 1,
      boneIndices: [0, 1, 2, 3],
      weights: [100, 100, 50, 5],
    });
    const issues = validateBinding(bind, { boneCount: 4 });
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('flags weight-sum mismatch', () => {
    const bind = makeBinding({
      vertexCount: 1,
      boneIndices: [0, 1, 2, 3],
      weights: [100, 100, 50, 4], // sum = 254
    });
    const issues = validateBinding(bind);
    expect(issues.some((i) => i.code === 'weight-sum-mismatch')).toBe(true);
  });

  it('flags an isolated vertex with all-zero weights', () => {
    const bind = makeBinding({
      vertexCount: 1,
      boneIndices: [0, 0, 0, 0],
      weights: [0, 0, 0, 0],
    });
    const issues = validateBinding(bind);
    expect(issues.some((i) => i.code === 'isolated-vertex')).toBe(true);
  });

  it('flags out-of-range bone indices on positive weights', () => {
    const bind = makeBinding({
      vertexCount: 1,
      boneIndices: [10, 0, 0, 0],
      weights: [WEIGHT_UNORM_MAX, 0, 0, 0],
    });
    const issues = validateBinding(bind, { boneCount: 4 });
    expect(issues.some((i) => i.code === 'bone-index-out-of-range')).toBe(true);
  });

  it('flags array-length mismatch as a single global error and bails early', () => {
    const bind: SkinBinding = {
      meshId: 'm',
      vertexCount: 2,
      boneIndices: new Uint8Array(3), // wrong length
      weights: new Uint8Array(8),
    };
    const issues = validateBinding(bind);
    expect(issues.length).toBe(1);
    expect(issues[0]!.code).toBe('array-length-mismatch');
  });

  it('accepts the strict sum invariant out of the box', () => {
    const bind = makeBinding({
      vertexCount: 1,
      boneIndices: [0, 1, 2, 3],
      weights: [INFLUENCES_PER_VERTEX, 0, 0, WEIGHT_UNORM_MAX - INFLUENCES_PER_VERTEX],
    });
    const issues = validateBinding(bind, { boneCount: 4 });
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
  });
});
