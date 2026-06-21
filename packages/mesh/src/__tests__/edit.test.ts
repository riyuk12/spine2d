import { describe, expect, it } from 'vitest';
import {
  addVertex,
  emptyState,
  insertEdge,
  moveVertex,
  removeVertex,
  splitEdge,
} from '../edit.js';

function squareState() {
  let s = emptyState();
  s = addVertex(s, { x: 0, y: 0 });
  s = addVertex(s, { x: 10, y: 0 });
  s = addVertex(s, { x: 10, y: 10 });
  s = addVertex(s, { x: 0, y: 10 });
  return s;
}

describe('edit state ops', () => {
  it('addVertex assigns unique IDs', () => {
    const s = squareState();
    const ids = new Set(s.vertices.map((v) => v.id));
    expect(ids.size).toBe(4);
  });

  it('removeVertex strips touching edges', () => {
    let s = squareState();
    const targetId = s.vertices[0]!.id;
    s = removeVertex(s, targetId);
    expect(s.vertices.find((v) => v.id === targetId)).toBeUndefined();
    expect(s.edges.every((e) => e.a !== targetId && e.b !== targetId)).toBe(true);
  });

  it('moveVertex updates pos and returns a new object', () => {
    const s = squareState();
    const id = s.vertices[1]!.id;
    const s2 = moveVertex(s, id, { x: 99, y: 99 });
    expect(s2).not.toBe(s);
    expect(s2.vertices.find((v) => v.id === id)!.pos).toEqual({ x: 99, y: 99 });
  });

  it('insertEdge adds a constraint and re-triangulates so the edge is present', () => {
    let s = squareState();
    // Add an off-diagonal interior vertex so triangulation does NOT already
    // contain the diagonal we will constrain.
    s = addVertex(s, { x: 3, y: 7 });
    const a = s.vertices[0]!.id; // (0,0)
    const c = s.vertices[2]!.id; // (10,10) — diagonal
    const before = s.edges.length;
    const s2 = insertEdge(s, a, c);
    expect(s2.constraints.some((e) => (e.a === a && e.b === c) || (e.a === c && e.b === a)))
      .toBe(true);
    // The re-triangulation should have produced an edge between a and c.
    const has = s2.edges.some(
      (e) => (e.a === a && e.b === c) || (e.a === c && e.b === a),
    );
    expect(has).toBe(true);
    expect(s2.edges.length).toBeGreaterThanOrEqual(before);
  });

  it('splitEdge introduces a new vertex on the segment midpoint', () => {
    let s = squareState();
    // Pick any existing edge (Delaunay-derived) — say (0,1) on the bottom.
    const e = s.edges[0]!;
    const va = s.vertices.find((v) => v.id === e.a)!;
    const vb = s.vertices.find((v) => v.id === e.b)!;
    const nBefore = s.vertices.length;
    const s2 = splitEdge(s, e.id, 0.5);
    expect(s2.vertices.length).toBe(nBefore + 1);
    const newV = s2.vertices[s2.vertices.length - 1]!;
    expect(newV.pos.x).toBeCloseTo((va.pos.x + vb.pos.x) / 2);
    expect(newV.pos.y).toBeCloseTo((va.pos.y + vb.pos.y) / 2);
  });

  it('emptyState yields zero-length collections', () => {
    const s = emptyState();
    expect(s.vertices).toHaveLength(0);
    expect(s.edges).toHaveLength(0);
    expect(s.constraints).toHaveLength(0);
  });
});
