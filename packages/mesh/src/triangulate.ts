/**
 * Triangulation helpers.
 *
 *  - `delaunayTriangulate` — pure Delaunay via the `delaunator` library.
 *  - `constrainedDelaunay` — basic CDT: start from Delaunay, then for each
 *    constraint edge, remove crossing edges and re-triangulate the resulting
 *    polygonal hole via ear-clipping, then run local edge flips to restore
 *    Delaunay where unconstrained.
 *  - `earcutTriangulate` — `earcut` wrapper for hole-aware polygon
 *    triangulation (SVG paths, glyph outlines, etc.).
 *
 * Limitations of the CDT implementation here:
 *  - Assumes general position; collinear or duplicate input points may yield
 *    unexpected results.
 *  - Constraint edges must connect existing input points (no Steiner points
 *    introduced).
 *  - Best-effort flip pass — not a provably optimal CDT for adversarial input.
 *  - Suitable for editor mesh-editing where users insert a handful of
 *    constraints on small meshes (<1024 vertices per the project budget).
 */

// @ts-ignore — peer dep; types installed alongside the lib in app context.
import Delaunator from 'delaunator';
// @ts-ignore — peer dep
import earcut from 'earcut';

import type { Point2, PolygonWithHoles } from './types.js';

/**
 * Plain Delaunay triangulation of a 2-D point cloud.
 * Returns a flat triangle list (indices into `points`) of length 3·T.
 */
export function delaunayTriangulate(points: Point2[]): Uint32Array {
  if (points.length < 3) return new Uint32Array(0);
  const coords = new Float64Array(points.length * 2);
  for (let i = 0; i < points.length; i++) {
    coords[i * 2] = points[i]!.x;
    coords[i * 2 + 1] = points[i]!.y;
  }
  const d = new Delaunator(coords);
  // delaunator returns a Uint32Array of triangle vertex indices already.
  return Uint32Array.from(d.triangles as ArrayLike<number>);
}

// ────────────────────────────────────────────────────────────────────────────
// Constrained Delaunay
// ────────────────────────────────────────────────────────────────────────────

interface Triangle {
  v: [number, number, number];
}

function segmentsIntersect(
  a: Point2,
  b: Point2,
  c: Point2,
  d: Point2,
): boolean {
  // Proper intersection (no shared endpoints, no collinearity edge cases).
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (
    ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) &&
    ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))
  ) {
    return true;
  }
  return false;
}

function orient(a: Point2, b: Point2, c: Point2): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** In-circle predicate — returns >0 if d is inside the circumcircle of (a,b,c) when (a,b,c) is CCW. */
function inCircle(a: Point2, b: Point2, c: Point2, d: Point2): number {
  const ax = a.x - d.x;
  const ay = a.y - d.y;
  const bx = b.x - d.x;
  const by = b.y - d.y;
  const cx = c.x - d.x;
  const cy = c.y - d.y;
  const det =
    (ax * ax + ay * ay) * (bx * cy - cx * by) -
    (bx * bx + by * by) * (ax * cy - cx * ay) +
    (cx * cx + cy * cy) * (ax * by - bx * ay);
  return det;
}

interface EdgeKey {
  a: number;
  b: number;
}

function edgeKey(a: number, b: number): string {
  return a < b ? `${a}_${b}` : `${b}_${a}`;
}

/**
 * Constrained Delaunay triangulation.
 *
 * Returns a triangle list. The output is guaranteed to *contain* every
 * constraint edge as a triangle edge (best effort — see limitations above).
 */
export function constrainedDelaunay(
  points: Point2[],
  constraintEdges: ReadonlyArray<EdgeKey>,
): Uint32Array {
  const tris = delaunayTriangulate(points);
  if (constraintEdges.length === 0) return tris;

  // Build mutable triangle list.
  const triangles: Triangle[] = [];
  for (let i = 0; i < tris.length; i += 3) {
    triangles.push({ v: [tris[i]!, tris[i + 1]!, tris[i + 2]!] });
  }

  for (const c of constraintEdges) {
    insertConstraint(triangles, points, c.a, c.b);
  }

  // Restore Delaunay on non-constraint edges via flip pass (limited iterations).
  const fixed = new Set<string>();
  for (const c of constraintEdges) fixed.add(edgeKey(c.a, c.b));
  flipNonConstrained(triangles, points, fixed, 64);

  const out = new Uint32Array(triangles.length * 3);
  for (let i = 0; i < triangles.length; i++) {
    const t = triangles[i]!;
    out[i * 3] = t.v[0];
    out[i * 3 + 1] = t.v[1];
    out[i * 3 + 2] = t.v[2];
  }
  return out;
}

function insertConstraint(
  triangles: Triangle[],
  points: Point2[],
  a: number,
  b: number,
): void {
  // Check if edge already exists.
  for (const t of triangles) {
    const [x, y, z] = t.v;
    if (
      (x === a && y === b) ||
      (y === a && x === b) ||
      (y === a && z === b) ||
      (z === a && y === b) ||
      (z === a && x === b) ||
      (x === a && z === b)
    )
      return;
  }

  // Collect triangles whose interior is crossed by segment ab.
  const crossingIdx: number[] = [];
  const pa = points[a]!;
  const pb = points[b]!;
  for (let i = 0; i < triangles.length; i++) {
    const t = triangles[i]!;
    const v0 = points[t.v[0]]!;
    const v1 = points[t.v[1]]!;
    const v2 = points[t.v[2]]!;
    // Any edge of the triangle that properly crosses ab?
    if (
      segmentsIntersect(pa, pb, v0, v1) ||
      segmentsIntersect(pa, pb, v1, v2) ||
      segmentsIntersect(pa, pb, v2, v0)
    ) {
      crossingIdx.push(i);
    }
  }
  if (crossingIdx.length === 0) return;

  // Gather all unique vertices of removed triangles for re-triangulation.
  const polyVerts = new Set<number>();
  for (const i of crossingIdx) {
    for (const v of triangles[i]!.v) polyVerts.add(v);
  }
  // Remove crossing triangles (from highest index to lowest).
  crossingIdx.sort((x, y) => y - x);
  for (const i of crossingIdx) triangles.splice(i, 1);

  // Re-triangulate the resulting hole by simple fan from `a` to all other
  // poly vertices (or ear-clip if you wanted to be fancier). We add an edge
  // (a, b) explicitly and fan each side.
  const verts = Array.from(polyVerts).filter((v) => v !== a && v !== b);
  // Split verts by which side of segment ab they lie on.
  const left: number[] = [];
  const right: number[] = [];
  for (const v of verts) {
    const o = orient(pa, pb, points[v]!);
    if (o > 0) left.push(v);
    else if (o < 0) right.push(v);
  }

  // Sort each side by projection along ab so the fan is monotone.
  const dx = pb.x - pa.x;
  const dy = pb.y - pa.y;
  const proj = (v: number) => {
    const p = points[v]!;
    return (p.x - pa.x) * dx + (p.y - pa.y) * dy;
  };
  left.sort((x, y) => proj(x) - proj(y));
  right.sort((x, y) => proj(x) - proj(y));

  // Triangulate left side: walking strip [a, l0, l1, l2, ..., b]
  const stripL = [a, ...left, b];
  for (let i = 1; i < stripL.length - 1; i++) {
    triangles.push({ v: [a, stripL[i]!, stripL[i + 1]!] });
  }
  const stripR = [a, ...right, b];
  for (let i = 1; i < stripR.length - 1; i++) {
    triangles.push({ v: [a, stripR[i + 1]!, stripR[i]!] });
  }
}

function flipNonConstrained(
  triangles: Triangle[],
  points: Point2[],
  fixedEdges: Set<string>,
  maxPasses: number,
): void {
  // Build adjacency: edge -> [triIndex, triIndex?]
  for (let pass = 0; pass < maxPasses; pass++) {
    const adj = new Map<string, number[]>();
    for (let i = 0; i < triangles.length; i++) {
      const t = triangles[i]!;
      for (let e = 0; e < 3; e++) {
        const u = t.v[e]!;
        const v = t.v[(e + 1) % 3]!;
        const k = edgeKey(u, v);
        const list = adj.get(k);
        if (list) list.push(i);
        else adj.set(k, [i]);
      }
    }
    let flipped = false;
    for (const [k, tris] of adj) {
      if (tris.length !== 2) continue;
      if (fixedEdges.has(k)) continue;
      const [i, j] = tris as [number, number];
      const ti = triangles[i]!;
      const tj = triangles[j]!;
      // Find the two shared vertices and the two opposite ones.
      const shared: number[] = [];
      const oppI = ti.v.find((v) => !tj.v.includes(v));
      const oppJ = tj.v.find((v) => !ti.v.includes(v));
      if (oppI === undefined || oppJ === undefined) continue;
      for (const v of ti.v) if (tj.v.includes(v)) shared.push(v);
      if (shared.length !== 2) continue;
      const [s0, s1] = shared as [number, number];
      const a = points[s0]!;
      const b = points[s1]!;
      const c = points[oppI]!;
      const d = points[oppJ]!;
      // CCW orient of (c, a, b)?
      const ccw = orient(c, a, b) > 0;
      const a0 = ccw ? a : b;
      const b0 = ccw ? b : a;
      if (inCircle(a0, b0, c, d) > 0) {
        // Flip: replace shared edge (s0,s1) with (oppI,oppJ).
        triangles[i] = { v: [oppI, oppJ, s0] };
        triangles[j] = { v: [oppJ, oppI, s1] };
        flipped = true;
      }
    }
    if (!flipped) break;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Earcut (hole-aware)
// ────────────────────────────────────────────────────────────────────────────

/**
 * Triangulate a polygon-with-holes using earcut. Returns indices into the
 * flattened vertex array (outer ring first, then each hole concatenated).
 *
 * To map indices back to your own point list, walk outer then each hole in
 * the order given.
 */
export function earcutTriangulate(poly: PolygonWithHoles): Uint32Array {
  const flat: number[] = [];
  const holeStarts: number[] = [];

  for (const p of poly.outer) flat.push(p.x, p.y);
  for (const hole of poly.holes) {
    holeStarts.push(flat.length / 2);
    for (const p of hole) flat.push(p.x, p.y);
  }

  const tris = earcut(flat, holeStarts.length ? holeStarts : undefined, 2);
  return Uint32Array.from(tris as ArrayLike<number>);
}
