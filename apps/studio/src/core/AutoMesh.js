/**
 * Auto-mesh: outline polygon → Delaunay triangulation with optional interior
 * Poisson-disc sampling for deformation density.
 *
 * Ported from `@s2d/mesh`'s `auto-mesh.ts`. Returns mesh vertices in studio's
 * `{id, pos:{x,y}, uv:{u,v}}` shape so it slots in next to the existing
 * earcut-only `MeshHelper.fromPolygon` path.
 *
 * Algorithm:
 *   1. (Optional) Douglas-Peucker simplify the outline.
 *   2. Poisson-disc sample interior points filtered to inside-polygon.
 *   3. Delaunay-triangulate (outline ∪ interior).
 *   4. Drop triangles whose centroid falls outside the outline — handles
 *      concavities cleanly.
 *
 * The default density gives ~12 interior verts across the shorter side of
 * the bounding box, matching `commitPolygon`'s heuristic in the legacy
 * editor.
 */

import Delaunator from 'delaunator';
import { createVertex } from '../data/schema.js';

// ── Douglas-Peucker simplification ──────────────────────────────────────────

function perpDistSq(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = p.x - a.x;
    const ey = p.y - a.y;
    return ex * ex + ey * ey;
  }
  const cross = (p.x - a.x) * dy - (p.y - a.y) * dx;
  return (cross * cross) / lenSq;
}

export function simplifyPolygon(points, tolerance) {
  const n = points.length;
  if (n < 3) return points.slice();
  const tol2 = tolerance * tolerance;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let maxD2 = 0;
    let idx = -1;
    const a = points[s];
    const b = points[e];
    for (let i = s + 1; i < e; i++) {
      const d2 = perpDistSq(points[i], a, b);
      if (d2 > maxD2) {
        maxD2 = d2;
        idx = i;
      }
    }
    if (idx !== -1 && maxD2 > tol2) {
      keep[idx] = 1;
      stack.push([s, idx]);
      stack.push([idx, e]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(points[i]);
  return out;
}

// ── Poisson-disc sampling (Bridson) ─────────────────────────────────────────

export function poissonDiskSample(minX, minY, maxX, maxY, radius, k = 30, seed = 0xc0ffee) {
  if (radius <= 0) return [];
  const cell = radius / Math.SQRT2;
  const gw = Math.max(1, Math.ceil((maxX - minX) / cell));
  const gh = Math.max(1, Math.ceil((maxY - minY) / cell));
  const grid = new Int32Array(gw * gh).fill(-1);

  let s = seed | 0 || 1;
  const rand = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_003) / 1_000_003;
  };

  const points = [];
  const active = [];

  const insert = (p) => {
    const i = points.push(p) - 1;
    const gx = Math.floor((p.x - minX) / cell);
    const gy = Math.floor((p.y - minY) / cell);
    grid[gy * gw + gx] = i;
    active.push(i);
    return i;
  };

  const fits = (p) => {
    if (p.x < minX || p.y < minY || p.x > maxX || p.y > maxY) return false;
    const gx = Math.floor((p.x - minX) / cell);
    const gy = Math.floor((p.y - minY) / cell);
    const r2 = radius * radius;
    for (let yy = Math.max(0, gy - 2); yy <= Math.min(gh - 1, gy + 2); yy++) {
      for (let xx = Math.max(0, gx - 2); xx <= Math.min(gw - 1, gx + 2); xx++) {
        const idx = grid[yy * gw + xx];
        if (idx < 0) continue;
        const q = points[idx];
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        if (dx * dx + dy * dy < r2) return false;
      }
    }
    return true;
  };

  insert({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 });

  while (active.length) {
    const ai = Math.floor(rand() * active.length);
    const base = points[active[ai]];
    let placed = false;
    for (let i = 0; i < k; i++) {
      const theta = rand() * Math.PI * 2;
      const r = radius * (1 + rand());
      const np = { x: base.x + Math.cos(theta) * r, y: base.y + Math.sin(theta) * r };
      if (fits(np)) {
        insert(np);
        placed = true;
        break;
      }
    }
    if (!placed) active.splice(ai, 1);
  }

  return points;
}

// ── Point-in-polygon (ray casting) ──────────────────────────────────────────

export function pointInPolygon(p, poly) {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const pi = poly[i];
    const pj = poly[j];
    const intersect =
      pi.y > p.y !== pj.y > p.y &&
      p.x < ((pj.x - pi.x) * (p.y - pi.y)) / (pj.y - pi.y) + pi.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

// ── Delaunay (via delaunator) ───────────────────────────────────────────────

function delaunayTriangulate(points) {
  if (points.length < 3) return new Uint32Array(0);
  const coords = new Float64Array(points.length * 2);
  for (let i = 0; i < points.length; i++) {
    coords[i * 2] = points[i].x;
    coords[i * 2 + 1] = points[i].y;
  }
  const d = new Delaunator(coords);
  return Uint32Array.from(d.triangles);
}

// ── Public entry: autoMesh ──────────────────────────────────────────────────

/**
 * Build a triangulated mesh from a polygon outline.
 *
 * @param {Array<{x:number,y:number}>} outline — boundary points in atlas
 *   pixel space, CCW or CW (order is irrelevant; we use point-in-polygon
 *   centroid test to discard exterior triangles).
 * @param {number} atlasW — source atlas width (for UV computation).
 * @param {number} atlasH — source atlas height.
 * @param {object} [opts]
 * @param {number} [opts.density] — target interior vertex spacing in atlas
 *   pixels. Smaller = denser. Defaults to `min(bboxW, bboxH) / 12`.
 * @param {number} [opts.simplifyTolerance] — Douglas-Peucker tolerance.
 *   Defaults to 0 (no simplification).
 * @returns {{vertices:Array,indices:Array}} matches studio's mesh shape.
 */
export function autoMesh(outline, atlasW, atlasH, opts = {}) {
  if (outline.length < 3) return { vertices: [], indices: [] };

  const simplified = opts.simplifyTolerance > 0
    ? simplifyPolygon(outline, opts.simplifyTolerance)
    : outline.slice();
  if (simplified.length < 3) return { vertices: [], indices: [] };

  // Bounding box for Poisson sampling.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of simplified) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const bboxW = Math.max(1, maxX - minX);
  const bboxH = Math.max(1, maxY - minY);
  const density = opts.density ?? Math.max(8, Math.min(bboxW, bboxH) / 12);

  // Interior Poisson points, kept only if inside polygon.
  const interior = poissonDiskSample(minX, minY, maxX, maxY, density)
    .filter((p) => pointInPolygon(p, simplified));

  const pts = [...simplified, ...interior];

  // Delaunay-triangulate.
  const tris = delaunayTriangulate(pts);

  // Drop triangles whose centroid falls outside the outline.
  const kept = [];
  for (let i = 0; i < tris.length; i += 3) {
    const a = pts[tris[i]];
    const b = pts[tris[i + 1]];
    const c = pts[tris[i + 2]];
    const cx = (a.x + b.x + c.x) / 3;
    const cy = (a.y + b.y + c.y) / 3;
    if (pointInPolygon({ x: cx, y: cy }, simplified)) {
      kept.push(tris[i], tris[i + 1], tris[i + 2]);
    }
  }

  // Pack as studio-shape mesh (createVertex for stable ids + UVs).
  const vertices = pts.map((p) => createVertex(p.x, p.y, p.x / atlasW, p.y / atlasH));
  return { vertices, indices: kept };
}
