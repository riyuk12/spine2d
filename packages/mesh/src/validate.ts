/**
 * Mesh validation helpers used by the editor before saving / exporting and by
 * the export pipeline as a hard gate.
 */

import type { Mesh } from './types.js';

/** Returns triangle indices (i in [0, T)) of triangles whose area < epsArea. */
export function findDegenerateTriangles(
  mesh: Mesh,
  epsArea: number = 1e-6,
): number[] {
  const out: number[] = [];
  const { vertices, indices } = mesh;
  for (let t = 0; t < indices.length; t += 3) {
    const i0 = indices[t]!;
    const i1 = indices[t + 1]!;
    const i2 = indices[t + 2]!;
    const ax = vertices[i0 * 4]!;
    const ay = vertices[i0 * 4 + 1]!;
    const bx = vertices[i1 * 4]!;
    const by = vertices[i1 * 4 + 1]!;
    const cx = vertices[i2 * 4]!;
    const cy = vertices[i2 * 4 + 1]!;
    const area = Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) * 0.5;
    if (area < epsArea) out.push(t / 3);
  }
  return out;
}

/**
 * Returns pairs of *edge indices* (encoded as `[triA*3+edgeA, triB*3+edgeB]`)
 * whose underlying line segments properly intersect. Naïve O((3T)^2). Run
 * only at validation time on meshes ≤1024 vertices.
 */
export function findSelfIntersections(mesh: Mesh): Array<[number, number]> {
  const { vertices, indices } = mesh;
  type Seg = { i: number; ax: number; ay: number; bx: number; by: number; v0: number; v1: number };
  const segs: Seg[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const i0 = indices[t + e]!;
      const i1 = indices[t + ((e + 1) % 3)]!;
      segs.push({
        i: t + e,
        ax: vertices[i0 * 4]!,
        ay: vertices[i0 * 4 + 1]!,
        bx: vertices[i1 * 4]!,
        by: vertices[i1 * 4 + 1]!,
        v0: i0,
        v1: i1,
      });
    }
  }

  const out: Array<[number, number]> = [];
  for (let i = 0; i < segs.length; i++) {
    const A = segs[i]!;
    for (let j = i + 1; j < segs.length; j++) {
      const B = segs[j]!;
      // Skip segments sharing a vertex — they trivially "touch", not cross.
      if (A.v0 === B.v0 || A.v0 === B.v1 || A.v1 === B.v0 || A.v1 === B.v1)
        continue;
      if (
        properIntersect(A.ax, A.ay, A.bx, A.by, B.ax, B.ay, B.bx, B.by)
      ) {
        out.push([A.i, B.i]);
      }
    }
  }
  return out;
}

function properIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): boolean {
  const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const o1 = o(ax, ay, bx, by, cx, cy);
  const o2 = o(ax, ay, bx, by, dx, dy);
  const o3 = o(cx, cy, dx, dy, ax, ay);
  const o4 = o(cx, cy, dx, dy, bx, by);
  return (
    ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) &&
    ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))
  );
}

/**
 * Returns triangle indices that are NOT counter-clockwise (i.e. have negative
 * signed area). Useful as a sanity check before GPU upload.
 */
export function checkWindingOrder(mesh: Mesh): number[] {
  const out: number[] = [];
  const { vertices, indices } = mesh;
  for (let t = 0; t < indices.length; t += 3) {
    const i0 = indices[t]!;
    const i1 = indices[t + 1]!;
    const i2 = indices[t + 2]!;
    const ax = vertices[i0 * 4]!;
    const ay = vertices[i0 * 4 + 1]!;
    const bx = vertices[i1 * 4]!;
    const by = vertices[i1 * 4 + 1]!;
    const cx = vertices[i2 * 4]!;
    const cy = vertices[i2 * 4 + 1]!;
    const signed = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (signed <= 0) out.push(t / 3);
  }
  return out;
}

/** Rewrite indices in-place so every triangle is CCW. Mutates `mesh.indices`. */
export function fixWindingOrder(mesh: Mesh): Mesh {
  const indices = new Uint16Array(mesh.indices);
  const bad = checkWindingOrder({ ...mesh, indices });
  for (const t of bad) {
    const off = t * 3;
    const tmp = indices[off + 1]!;
    indices[off + 1] = indices[off + 2]!;
    indices[off + 2] = tmp;
  }
  return { ...mesh, indices };
}
