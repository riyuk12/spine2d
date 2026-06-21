/**
 * Auto-mesh: alpha outline → simplified polygon → Poisson sampled interior →
 * Delaunay triangulation clipped to the outline.
 */

import type { AlphaImage, Mesh, Point2 } from './types.js';
import { delaunayTriangulate } from './triangulate.js';

// ────────────────────────────────────────────────────────────────────────────
// Moore-neighbor contour tracing
// ────────────────────────────────────────────────────────────────────────────

/**
 * Trace alpha-channel outlines using Moore-neighbor tracing.
 *
 * Returns one polygon per connected component (including holes — each hole is
 * returned as its own polygon, traced clockwise; outer rings are CCW once
 * y-flipped to a math-style coordinate system, or CW in raw image space — we
 * keep raw image space here, so outer = CW and holes = CCW).
 *
 * Pixels with alpha >= `threshold` are considered solid.
 *
 * Complexity: O(W·H) for the visited bitmap + O(perimeter) per outline.
 */
export function traceAlphaOutline(
  image: AlphaImage,
  threshold: number = 16,
): Point2[][] {
  const { width: w, height: h, data } = image;
  const solid = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = data[i * 4 + 3] ?? 0;
    solid[i] = a >= threshold ? 1 : 0;
  }

  // Visited "edge cells" — we only need to start tracing once per component.
  const visited = new Uint8Array(w * h);
  const outlines: Point2[][] = [];

  // Moore neighborhood, 8-connected, in clockwise order starting from "left".
  // (dx, dy) pairs.
  const N8: ReadonlyArray<readonly [number, number]> = [
    [-1, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
    [1, 0],
    [1, 1],
    [0, 1],
    [-1, 1],
  ];

  const at = (x: number, y: number): number => {
    if (x < 0 || y < 0 || x >= w || y >= h) return 0;
    return solid[y * w + x] ?? 0;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue;
      if (visited[y * w + x]) continue;
      // Is this a boundary pixel? (has a non-solid 4-neighbor or touches the border)
      const isBoundary =
        x === 0 ||
        y === 0 ||
        x === w - 1 ||
        y === h - 1 ||
        !at(x - 1, y) ||
        !at(x + 1, y) ||
        !at(x, y - 1) ||
        !at(x, y + 1);
      if (!isBoundary) continue;

      // Trace
      const start: Point2 = { x, y };
      const outline: Point2[] = [start];
      visited[y * w + x] = 1;

      let cx = x;
      let cy = y;
      // Direction we entered from. We came from "outside" — assume from the
      // left (index 0 in N8). Standard Moore-neighbor "backtrack" trick.
      let backtrack = 0;

      // Safety cap on perimeter
      const cap = w * h * 4;
      let steps = 0;
      while (steps++ < cap) {
        // Search neighborhood clockwise from one past the backtrack.
        let found = false;
        for (let k = 1; k <= 8; k++) {
          const ni = (backtrack + k) & 7;
          const [dx, dy] = N8[ni]!;
          const nx = cx + dx;
          const ny = cy + dy;
          if (at(nx, ny)) {
            // Moved to neighbor; the new backtrack points back at (cx, cy),
            // i.e. opposite of (dx, dy).
            backtrack = (ni + 4) & 7;
            cx = nx;
            cy = ny;
            visited[ny * w + nx] = 1;
            outline.push({ x: cx, y: cy });
            found = true;
            break;
          }
        }
        if (!found) break;
        // Termination: Jacob's stopping criterion — reached start with same backtrack.
        if (cx === start.x && cy === start.y && outline.length > 2) break;
      }

      if (outline.length >= 3) outlines.push(outline);
    }
  }

  return outlines;
}

// ────────────────────────────────────────────────────────────────────────────
// Douglas-Peucker simplification
// ────────────────────────────────────────────────────────────────────────────

/**
 * Simplify a polyline / closed polygon using the Douglas-Peucker algorithm.
 * `tolerance` is the maximum perpendicular distance any removed vertex may
 * sit from the simplified segment.
 *
 * Returns a new array of points; input is not mutated.
 */
export function simplifyPolygon(points: Point2[], tolerance: number): Point2[] {
  const n = points.length;
  if (n < 3) return points.slice();
  const tol2 = tolerance * tolerance;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;

  const stack: Array<[number, number]> = [[0, n - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let maxD2 = 0;
    let idx = -1;
    const a = points[s]!;
    const b = points[e]!;
    for (let i = s + 1; i < e; i++) {
      const d2 = perpDistSq(points[i]!, a, b);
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

  const out: Point2[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(points[i]!);
  return out;
}

function perpDistSq(p: Point2, a: Point2, b: Point2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = p.x - a.x;
    const ey = p.y - a.y;
    return ex * ex + ey * ey;
  }
  // perpendicular distance from p to infinite line a-b
  const cross = (p.x - a.x) * dy - (p.y - a.y) * dx;
  return (cross * cross) / lenSq;
}

// ────────────────────────────────────────────────────────────────────────────
// Poisson-disk sampling (Bridson's algorithm, 2D)
// ────────────────────────────────────────────────────────────────────────────

/**
 * Sample points inside an axis-aligned bounding box with minimum spacing
 * `radius`. Returns roughly uniform-density samples; deterministic given a
 * seed.
 */
export function poissonDiskSample(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  radius: number,
  k: number = 30,
  seed: number = 0xc0ffee,
): Point2[] {
  if (radius <= 0) return [];
  const cell = radius / Math.SQRT2;
  const gw = Math.max(1, Math.ceil((maxX - minX) / cell));
  const gh = Math.max(1, Math.ceil((maxY - minY) / cell));
  const grid: Int32Array = new Int32Array(gw * gh).fill(-1);

  // Tiny xorshift PRNG so tests are deterministic.
  let s = seed | 0 || 1;
  const rand = (): number => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_003) / 1_000_003;
  };

  const points: Point2[] = [];
  const active: number[] = [];

  const insert = (p: Point2): number => {
    const i = points.push(p) - 1;
    const gx = Math.floor((p.x - minX) / cell);
    const gy = Math.floor((p.y - minY) / cell);
    grid[gy * gw + gx] = i;
    active.push(i);
    return i;
  };

  const fits = (p: Point2): boolean => {
    if (p.x < minX || p.y < minY || p.x > maxX || p.y > maxY) return false;
    const gx = Math.floor((p.x - minX) / cell);
    const gy = Math.floor((p.y - minY) / cell);
    const r2 = radius * radius;
    for (let yy = Math.max(0, gy - 2); yy <= Math.min(gh - 1, gy + 2); yy++) {
      for (let xx = Math.max(0, gx - 2); xx <= Math.min(gw - 1, gx + 2); xx++) {
        const idx = grid[yy * gw + xx]!;
        if (idx < 0) continue;
        const q = points[idx]!;
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        if (dx * dx + dy * dy < r2) return false;
      }
    }
    return true;
  };

  // Seed point at centre.
  insert({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 });

  while (active.length) {
    const ai = Math.floor(rand() * active.length);
    const baseIdx = active[ai]!;
    const base = points[baseIdx]!;
    let placed = false;
    for (let i = 0; i < k; i++) {
      const theta = rand() * Math.PI * 2;
      const r = radius * (1 + rand());
      const np: Point2 = {
        x: base.x + Math.cos(theta) * r,
        y: base.y + Math.sin(theta) * r,
      };
      if (fits(np)) {
        insert(np);
        placed = true;
        break;
      }
    }
    if (!placed) {
      active.splice(ai, 1);
    }
  }

  return points;
}

// ────────────────────────────────────────────────────────────────────────────
// Point-in-polygon (ray casting; handles holes)
// ────────────────────────────────────────────────────────────────────────────

export function pointInPolygon(p: Point2, poly: Point2[]): boolean {
  let inside = false;
  const n = poly.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const pi = poly[i]!;
    const pj = poly[j]!;
    const intersect =
      pi.y > p.y !== pj.y > p.y &&
      p.x < ((pj.x - pi.x) * (p.y - pi.y)) / (pj.y - pi.y) + pi.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

// ────────────────────────────────────────────────────────────────────────────
// buildGridMesh
// ────────────────────────────────────────────────────────────────────────────

/**
 * Build a uniform `cols × rows` grid mesh covering the rectangle `[0, width] ×
 * [0, height]`. Produces `(cols+1) × (rows+1)` vertices and two triangles per
 * cell.
 *
 * Vertices are emitted in atlas-pixel space (origin at top-left, y-down); UVs
 * are normalised to [0, 1] across the rect. This matches the convention used
 * by `autoMesh` and the document/renderer pipeline (see scene builder for the
 * Y-flip into world-Y-up at pack time).
 *
 * The grid mode is the preferred mesh layout for rectangular images / photos
 * where the alpha-trace path produces a single perimeter polygon and no
 * predictable interior topology. With a grid, every region of the image gets
 * the same vertex density, so bone-driven deformation is uniform.
 */
export function buildGridMesh(
  width: number,
  height: number,
  cols: number = 20,
  rows: number = 20,
): Mesh {
  const c = Math.max(1, Math.floor(cols));
  const r = Math.max(1, Math.floor(rows));
  const vw = c + 1;
  const vh = r + 1;
  const verts = new Float32Array(vw * vh * 4);
  for (let j = 0; j < vh; j++) {
    for (let i = 0; i < vw; i++) {
      const u = i / c;
      const v = j / r;
      const idx = (j * vw + i) * 4;
      verts[idx] = u * width;
      verts[idx + 1] = v * height;
      verts[idx + 2] = u;
      verts[idx + 3] = v;
    }
  }
  const indices = new Uint16Array(c * r * 6);
  let ti = 0;
  for (let j = 0; j < r; j++) {
    for (let i = 0; i < c; i++) {
      const a = j * vw + i;
      const b = a + 1;
      const cc = a + vw;
      const d = cc + 1;
      // CCW in atlas-Y-down space (becomes CW after Y-flip; renderer accepts both).
      indices[ti++] = a;
      indices[ti++] = b;
      indices[ti++] = cc;
      indices[ti++] = b;
      indices[ti++] = d;
      indices[ti++] = cc;
    }
  }
  return {
    vertices: verts,
    indices,
    uvRect: { x: 0, y: 0, w: width, h: height },
  };
}

// ────────────────────────────────────────────────────────────────────────────
// autoMesh
// ────────────────────────────────────────────────────────────────────────────

/**
 * Build a triangulated mesh from a single outline.
 *
 * `density` ~ desired vertex spacing in source-image units. Smaller = denser.
 * UVs are computed by normalising x/y against the outline bounding box.
 */
export function autoMesh(outline: Point2[], density: number): Mesh {
  if (outline.length < 3) {
    return { vertices: new Float32Array(0), indices: new Uint16Array(0) };
  }

  // Bounding box for UV normalisation + sample region.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of outline) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const w = maxX - minX || 1;
  const h = maxY - minY || 1;

  // 1. Boundary points (outline).
  const pts: Point2[] = outline.slice();

  // 2. Interior Poisson samples, kept only if inside polygon.
  const interior = poissonDiskSample(minX, minY, maxX, maxY, density);
  for (const p of interior) {
    if (pointInPolygon(p, outline)) pts.push(p);
  }

  // 3. Delaunay triangulate full set.
  const tris = delaunayTriangulate(pts);

  // 4. Filter triangles whose centroid lies outside the polygon (handles concavities).
  const keptIndices: number[] = [];
  for (let i = 0; i < tris.length; i += 3) {
    const a = pts[tris[i]!]!;
    const b = pts[tris[i + 1]!]!;
    const c = pts[tris[i + 2]!]!;
    const cx = (a.x + b.x + c.x) / 3;
    const cy = (a.y + b.y + c.y) / 3;
    if (pointInPolygon({ x: cx, y: cy }, outline)) {
      keptIndices.push(tris[i]!, tris[i + 1]!, tris[i + 2]!);
    }
  }

  // 5. Pack interleaved vertex buffer with UVs in [0, 1] across bbox.
  const verts = new Float32Array(pts.length * 4);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    verts[i * 4] = p.x;
    verts[i * 4 + 1] = p.y;
    verts[i * 4 + 2] = (p.x - minX) / w;
    verts[i * 4 + 3] = (p.y - minY) / h;
  }

  return {
    vertices: verts,
    indices: new Uint16Array(keptIndices),
    uvRect: { x: minX, y: minY, w, h },
  };
}
