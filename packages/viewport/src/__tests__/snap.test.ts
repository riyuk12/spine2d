import { describe, expect, it } from 'vitest';
import { snapPoint, targetsFromVertices } from '../snap.js';

describe('snap', () => {
  it('snaps to nearest vertex when within threshold', () => {
    const targets = targetsFromVertices([10, 10, 20, 20, 0, 0]);
    const r = snapPoint([10.4, 10.2], { threshold: 1, targets });
    expect(r.target?.kind).toBe('vertex');
    expect(r.point[0]).toBe(10);
    expect(r.point[1]).toBe(10);
  });

  it('keeps original point when no target is within threshold', () => {
    const targets = targetsFromVertices([10, 10]);
    const r = snapPoint([50, 50], { threshold: 1, targets });
    expect(r.target).toBeNull();
    expect(r.point[0]).toBe(50);
    expect(r.point[1]).toBe(50);
  });

  it('snaps to grid when grid is closer than vertex targets', () => {
    const r = snapPoint([5.2, 4.9], { threshold: 0.5, gridSize: 1 });
    expect(r.target?.kind).toBe('grid');
    expect(r.point[0]).toBe(5);
    expect(r.point[1]).toBe(5);
  });

  it('prefers a discrete target over the grid at equal distance', () => {
    // Point sits exactly midway: vertex at (1,0), grid would also be (1,0) but
    // grid only wins on strict-less, so vertex must be preferred.
    const targets = targetsFromVertices([1, 0]);
    const r = snapPoint([0.5, 0], { threshold: 1, targets, gridSize: 1 });
    expect(r.target?.kind).toBe('vertex');
  });

  it('respects gridSize=0 (disabled)', () => {
    const r = snapPoint([0.49, 0.49], { threshold: 1, gridSize: 0 });
    expect(r.target).toBeNull();
  });
});
