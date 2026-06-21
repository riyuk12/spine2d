import { describe, expect, it } from 'vitest';
import { NO_PARENT, createSkeleton } from '../index.js';

describe('topological sort stability', () => {
  it('preserves input order among siblings', () => {
    const sk = createSkeleton([
      { name: 'root' },
      { name: 'first', parent: 'root' },
      { name: 'second', parent: 'root' },
      { name: 'third', parent: 'root' },
    ]);
    expect(sk.bones.map((b) => b.name)).toEqual(['root', 'first', 'second', 'third']);
  });

  it('all parents precede children', () => {
    // Diamond-like (but tree): root -> a, root -> b, a -> c, b -> d
    const sk = createSkeleton([
      { name: 'd', parent: 'b' },
      { name: 'c', parent: 'a' },
      { name: 'b', parent: 'root' },
      { name: 'a', parent: 'root' },
      { name: 'root' },
    ]);
    sk.bones.forEach((b, i) => {
      if (b.parent !== NO_PARENT) expect(b.parent).toBeLessThan(i);
    });
  });

  it('records every root in rootIndices', () => {
    const sk = createSkeleton([
      { name: 'r1' },
      { name: 'c', parent: 'r1' },
      { name: 'r2' },
    ]);
    const roots = sk.rootIndices.map((i) => sk.bones[i]!.name).sort();
    expect(roots).toEqual(['r1', 'r2']);
  });
});
