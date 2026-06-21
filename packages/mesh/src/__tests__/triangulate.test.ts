import { describe, expect, it } from 'vitest';
import { delaunayTriangulate, earcutTriangulate } from '../triangulate.js';
import type { Point2 } from '../types.js';

describe('delaunayTriangulate', () => {
  it('produces 2 triangles for a unit square (4 points)', () => {
    const square: Point2[] = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
    const tris = delaunayTriangulate(square);
    expect(tris.length).toBe(6); // 2 triangles · 3 indices
    // Indices reference all 4 corners.
    const set = new Set(Array.from(tris));
    expect(set.size).toBe(4);
  });

  it('handles a known 5-point set (square + centre)', () => {
    const pts: Point2[] = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
      { x: 0.5, y: 0.5 },
    ];
    const tris = delaunayTriangulate(pts);
    // 5 points, 1 added inside ⇒ 4 triangles.
    expect(tris.length / 3).toBe(4);
  });

  it('returns empty array for <3 points', () => {
    expect(delaunayTriangulate([])).toHaveLength(0);
    expect(delaunayTriangulate([{ x: 0, y: 0 }])).toHaveLength(0);
  });
});

describe('earcutTriangulate', () => {
  it('triangulates a square with no holes', () => {
    const tris = earcutTriangulate({
      outer: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ],
      holes: [],
    });
    expect(tris.length).toBe(6);
  });
});
