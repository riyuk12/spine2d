/**
 * Unit tests for the wireframe edge extractor used by the mesh overlay.
 *
 * The renderer dedupes shared triangle edges so an N-triangle mesh produces
 * O(N) lines instead of O(3N). These tests pin that invariant plus a few
 * edge cases (degenerate triangles, odd-length input, single triangle).
 */

import { describe, expect, it } from 'vitest';
import { extractMeshEdges, type MeshEdge } from '../render/wireframeEdges';

/** Stable string representation for set-comparison. */
function asKeySet(edges: readonly MeshEdge[]): Set<string> {
  return new Set(edges.map((e) => `${e.a}-${e.b}`));
}

describe('extractMeshEdges', () => {
  it('returns 5 unique edges for a quad split into two triangles', () => {
    // Two triangles (0,1,2) and (0,2,3) share edge (0,2). Total triangle
    // edges = 6; unique edges should be 5.
    const indices = [0, 1, 2, 0, 2, 3];
    const edges = extractMeshEdges(indices);
    expect(edges).toHaveLength(5);
    expect(asKeySet(edges)).toEqual(
      new Set(['0-1', '1-2', '0-2', '2-3', '0-3']),
    );
  });

  it('canonicalises edge direction (a<b)', () => {
    const indices = [2, 0, 1];
    const edges = extractMeshEdges(indices);
    for (const e of edges) {
      expect(e.a).toBeLessThan(e.b);
    }
  });

  it('returns 3 edges for a single triangle', () => {
    const edges = extractMeshEdges([0, 1, 2]);
    expect(edges).toHaveLength(3);
    expect(asKeySet(edges)).toEqual(new Set(['0-1', '1-2', '0-2']));
  });

  it('returns an empty list when given an empty index buffer', () => {
    expect(extractMeshEdges([])).toEqual([]);
  });

  it('drops trailing indices that do not form a full triangle', () => {
    // Three indices = 1 triangle; trailing two are ignored.
    const edges = extractMeshEdges([0, 1, 2, 3, 4]);
    expect(edges).toHaveLength(3);
  });

  it('skips degenerate edges where both endpoints are equal', () => {
    // Degenerate triangle (0,0,1) has one non-degenerate edge: 0-1.
    const edges = extractMeshEdges([0, 0, 1]);
    expect(edges).toHaveLength(1);
    expect(edges[0]).toEqual({ a: 0, b: 1 });
  });

  it('preserves insertion order across triangles', () => {
    // First triangle contributes (0,1), (1,2), (0,2); second adds only (2,3) and (0,3).
    const edges = extractMeshEdges([0, 1, 2, 0, 2, 3]);
    expect(edges.map((e) => `${e.a}-${e.b}`)).toEqual([
      '0-1',
      '1-2',
      '0-2',
      '2-3',
      '0-3',
    ]);
  });

  it('handles a strip of triangles with shared edges', () => {
    // 4-vertex strip: (0,1,2), (1,3,2) — share edge (1,2).
    const edges = extractMeshEdges([0, 1, 2, 1, 3, 2]);
    expect(edges).toHaveLength(5);
    expect(asKeySet(edges)).toEqual(
      new Set(['0-1', '1-2', '0-2', '1-3', '2-3']),
    );
  });
});
