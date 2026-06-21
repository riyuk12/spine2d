import { describe, expect, it } from 'vitest';
import type { Mesh } from '../types.js';
import {
  checkWindingOrder,
  findDegenerateTriangles,
  findSelfIntersections,
  fixWindingOrder,
} from '../validate.js';

function meshOf(vertices: number[][], indices: number[]): Mesh {
  const v = new Float32Array(vertices.length * 4);
  vertices.forEach(([x, y], i) => {
    v[i * 4] = x!;
    v[i * 4 + 1] = y!;
    v[i * 4 + 2] = 0;
    v[i * 4 + 3] = 0;
  });
  return { vertices: v, indices: new Uint16Array(indices) };
}

describe('validate', () => {
  it('findDegenerateTriangles catches zero-area triangles', () => {
    const m = meshOf(
      [
        [0, 0],
        [1, 0],
        [2, 0], // all collinear
      ],
      [0, 1, 2],
    );
    expect(findDegenerateTriangles(m)).toEqual([0]);
  });

  it('findDegenerateTriangles returns [] for a proper triangle', () => {
    const m = meshOf([[0, 0], [1, 0], [0, 1]], [0, 1, 2]);
    expect(findDegenerateTriangles(m)).toEqual([]);
  });

  it('checkWindingOrder flags CW triangles', () => {
    const m = meshOf([[0, 0], [0, 1], [1, 0]], [0, 1, 2]); // CW
    expect(checkWindingOrder(m)).toEqual([0]);
  });

  it('fixWindingOrder flips offenders', () => {
    const m = meshOf([[0, 0], [0, 1], [1, 0]], [0, 1, 2]);
    const fixed = fixWindingOrder(m);
    expect(checkWindingOrder(fixed)).toEqual([]);
  });

  it('findSelfIntersections detects crossing edges', () => {
    // Two non-adjacent triangles arranged so their edges cross.
    // Tri A: (0,0)-(4,4)-(4,0). Tri B: (1,2)-(5,2)-(5,3).
    // Edge (0,0)-(4,4) crosses (1,2)-(5,2).
    const m = meshOf(
      [
        [0, 0],
        [4, 4],
        [4, 0],
        [1, 2],
        [5, 2],
        [5, 3],
      ],
      [0, 1, 2, 3, 4, 5],
    );
    const hits = findSelfIntersections(m);
    expect(hits.length).toBeGreaterThan(0);
  });
});
