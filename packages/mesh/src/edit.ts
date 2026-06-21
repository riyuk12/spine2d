/**
 * Immutable editor operations on `MeshEditState`. Every op returns a new
 * state object — the document/undo system can therefore diff cheaply and
 * record commands without deep cloning.
 *
 * Re-triangulation is delegated to `triangulate.ts` so this module stays
 * focused on bookkeeping (IDs, constraints, edge derivation).
 */

import type { Edge, MeshEditState, Point2, Vertex } from './types.js';
import { constrainedDelaunay } from './triangulate.js';

function nextId(state: MeshEditState, which: 'vertex' | 'edge'): number {
  return which === 'vertex' ? state.nextVertexId : state.nextEdgeId;
}

/** Re-triangulate; rebuild `state.edges` from triangle edges (constraints preserved). */
function retriangulate(state: MeshEditState): MeshEditState {
  const points: Point2[] = state.vertices.map((v) => v.pos);
  const idById = new Map<number, number>();
  state.vertices.forEach((v, i) => idById.set(v.id, i));

  const cInput = state.constraints
    .map((e) => {
      const a = idById.get(e.a);
      const b = idById.get(e.b);
      return a !== undefined && b !== undefined ? { a, b } : null;
    })
    .filter((x): x is { a: number; b: number } => x !== null);

  const tris = constrainedDelaunay(points, cInput);

  // Derive a unique edge list from triangle edges.
  const seen = new Map<string, Edge>();
  let nextEid = nextId(state, 'edge');
  const key = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`);

  // Preserve constraint edge IDs.
  for (const c of state.constraints) {
    seen.set(key(c.a, c.b), { id: c.id, a: c.a, b: c.b });
  }

  for (let i = 0; i < tris.length; i += 3) {
    const i0 = tris[i]!;
    const i1 = tris[i + 1]!;
    const i2 = tris[i + 2]!;
    const v0 = state.vertices[i0]!.id;
    const v1 = state.vertices[i1]!.id;
    const v2 = state.vertices[i2]!.id;
    for (const [a, b] of [
      [v0, v1],
      [v1, v2],
      [v2, v0],
    ] as const) {
      const k = key(a, b);
      if (!seen.has(k)) {
        seen.set(k, { id: nextEid++, a, b });
      }
    }
  }

  return {
    vertices: state.vertices,
    edges: Array.from(seen.values()),
    constraints: state.constraints,
    nextVertexId: state.nextVertexId,
    nextEdgeId: nextEid,
  };
}

/** Add a vertex at `pos`, computing UV from the supplied UV (or pos if absent). */
export function addVertex(
  state: MeshEditState,
  pos: Point2,
  uv?: Point2,
): MeshEditState {
  const id = nextId(state, 'vertex');
  const v: Vertex = { id, pos: { ...pos }, uv: uv ? { ...uv } : { ...pos } };
  const next: MeshEditState = {
    vertices: [...state.vertices, v],
    edges: state.edges,
    constraints: state.constraints,
    nextVertexId: id + 1,
    nextEdgeId: state.nextEdgeId,
  };
  return retriangulate(next);
}

/** Remove a vertex by ID; also strips any edges/constraints touching it. */
export function removeVertex(state: MeshEditState, id: number): MeshEditState {
  const vertices = state.vertices.filter((v) => v.id !== id);
  if (vertices.length === state.vertices.length) return state;
  const edges = state.edges.filter((e) => e.a !== id && e.b !== id);
  const constraints = state.constraints.filter((e) => e.a !== id && e.b !== id);
  return retriangulate({
    vertices,
    edges,
    constraints,
    nextVertexId: state.nextVertexId,
    nextEdgeId: state.nextEdgeId,
  });
}

/** Move a vertex to a new position. */
export function moveVertex(
  state: MeshEditState,
  id: number,
  pos: Point2,
): MeshEditState {
  let changed = false;
  const vertices = state.vertices.map((v) => {
    if (v.id !== id) return v;
    changed = true;
    return { ...v, pos: { ...pos } };
  });
  if (!changed) return state;
  // Topology unchanged; we still re-triangulate because Delaunay-ness depends on position.
  return retriangulate({
    vertices,
    edges: state.edges,
    constraints: state.constraints,
    nextVertexId: state.nextVertexId,
    nextEdgeId: state.nextEdgeId,
  });
}

/**
 * Insert a constraint edge between vertex IDs (a, b), then re-triangulate so
 * the resulting mesh respects it. If the edge already exists as a constraint,
 * the state is returned unchanged.
 */
export function insertEdge(
  state: MeshEditState,
  a: number,
  b: number,
): MeshEditState {
  if (a === b) return state;
  if (
    state.constraints.some(
      (e) => (e.a === a && e.b === b) || (e.a === b && e.b === a),
    )
  ) {
    return state;
  }
  if (
    !state.vertices.some((v) => v.id === a) ||
    !state.vertices.some((v) => v.id === b)
  ) {
    return state;
  }
  const eid = nextId(state, 'edge');
  const constraints = [...state.constraints, { id: eid, a, b }];
  return retriangulate({
    vertices: state.vertices,
    edges: state.edges,
    constraints,
    nextVertexId: state.nextVertexId,
    nextEdgeId: eid + 1,
  });
}

/**
 * Split edge `edgeId` at parameter `t` ∈ [0, 1] (0 = endpoint a, 1 = endpoint b).
 * Adds a new vertex on the edge and re-triangulates.
 */
export function splitEdge(
  state: MeshEditState,
  edgeId: number,
  t: number,
): MeshEditState {
  const e =
    state.edges.find((x) => x.id === edgeId) ??
    state.constraints.find((x) => x.id === edgeId);
  if (!e) return state;
  const va = state.vertices.find((v) => v.id === e.a);
  const vb = state.vertices.find((v) => v.id === e.b);
  if (!va || !vb) return state;
  const tc = Math.max(0, Math.min(1, t));
  const pos: Point2 = {
    x: va.pos.x + (vb.pos.x - va.pos.x) * tc,
    y: va.pos.y + (vb.pos.y - va.pos.y) * tc,
  };
  const uv: Point2 = {
    x: va.uv.x + (vb.uv.x - va.uv.x) * tc,
    y: va.uv.y + (vb.uv.y - va.uv.y) * tc,
  };
  const newId = nextId(state, 'vertex');
  const newVertex: Vertex = { id: newId, pos, uv };

  // If splitting a constraint, replace it with two constraint halves.
  const wasConstraint = state.constraints.some((c) => c.id === edgeId);
  let constraints = state.constraints;
  let nextEid = nextId(state, 'edge');
  if (wasConstraint) {
    constraints = state.constraints.filter((c) => c.id !== edgeId);
    constraints = [
      ...constraints,
      { id: nextEid++, a: e.a, b: newId },
      { id: nextEid++, a: newId, b: e.b },
    ];
  }

  return retriangulate({
    vertices: [...state.vertices, newVertex],
    edges: state.edges,
    constraints,
    nextVertexId: newId + 1,
    nextEdgeId: nextEid,
  });
}

/** Build an empty edit state. */
export function emptyState(): MeshEditState {
  return {
    vertices: [],
    edges: [],
    constraints: [],
    nextVertexId: 1,
    nextEdgeId: 1,
  };
}
