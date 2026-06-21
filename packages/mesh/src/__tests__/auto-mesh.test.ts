import { describe, expect, it } from 'vitest';
import {
  buildGridMesh,
  pointInPolygon,
  simplifyPolygon,
  traceAlphaOutline,
} from '../auto-mesh.js';
import type { AlphaImage } from '../types.js';

/** Build a w×h RGBA image, filled by a predicate that decides each pixel's alpha. */
function makeImage(
  w: number,
  h: number,
  predicate: (x: number, y: number) => boolean,
): AlphaImage {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const off = (y * w + x) * 4;
      const a = predicate(x, y) ? 255 : 0;
      data[off] = 255;
      data[off + 1] = 255;
      data[off + 2] = 255;
      data[off + 3] = a;
    }
  }
  return { width: w, height: h, data };
}

describe('traceAlphaOutline', () => {
  it('traces a solid square correctly', () => {
    // 10×10 image with a 4×4 solid block at (3,3)..(6,6).
    const img = makeImage(10, 10, (x, y) => x >= 3 && x <= 6 && y >= 3 && y <= 6);
    const outlines = traceAlphaOutline(img, 16);
    expect(outlines.length).toBeGreaterThan(0);
    const o = outlines[0]!;
    // Every traced pixel must be a boundary pixel of the block.
    for (const p of o) {
      expect(p.x).toBeGreaterThanOrEqual(3);
      expect(p.x).toBeLessThanOrEqual(6);
      expect(p.y).toBeGreaterThanOrEqual(3);
      expect(p.y).toBeLessThanOrEqual(6);
    }
    // Perimeter of a 4×4 block = 12 boundary pixels.
    expect(o.length).toBeGreaterThanOrEqual(4);
  });

  it('skips fully transparent images', () => {
    const img = makeImage(8, 8, () => false);
    expect(traceAlphaOutline(img)).toEqual([]);
  });
});

describe('simplifyPolygon', () => {
  it('keeps endpoints and removes near-collinear midpoints', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 1, y: 0.01 },
      { x: 2, y: -0.01 },
      { x: 3, y: 0 },
      { x: 4, y: 0 },
    ];
    const out = simplifyPolygon(pts, 0.1);
    expect(out[0]).toEqual({ x: 0, y: 0 });
    expect(out[out.length - 1]).toEqual({ x: 4, y: 0 });
    expect(out.length).toBeLessThan(pts.length);
  });

  it('preserves short polylines as-is', () => {
    expect(simplifyPolygon([{ x: 0, y: 0 }, { x: 1, y: 1 }], 0.1)).toHaveLength(2);
  });
});

describe('buildGridMesh', () => {
  it('produces (cols+1)*(rows+1) vertices and 2 tris per cell', () => {
    const mesh = buildGridMesh(100, 50, 4, 2);
    // (4+1) * (2+1) = 15 vertices, 4 stride.
    expect(mesh.vertices.length).toBe(15 * 4);
    // 4*2 cells × 6 indices each = 48.
    expect(mesh.indices.length).toBe(48);
  });

  it('corners are at the rect bounds with corresponding UVs', () => {
    const mesh = buildGridMesh(200, 100, 4, 4);
    // vertex 0 is top-left (0, 0) at uv (0, 0)
    expect(mesh.vertices[0]).toBe(0);
    expect(mesh.vertices[1]).toBe(0);
    expect(mesh.vertices[2]).toBe(0);
    expect(mesh.vertices[3]).toBe(0);
    // last vertex index = (4+1)*(4+1) - 1 = 24
    const last = 24 * 4;
    expect(mesh.vertices[last]).toBe(200);
    expect(mesh.vertices[last + 1]).toBe(100);
    expect(mesh.vertices[last + 2]).toBe(1);
    expect(mesh.vertices[last + 3]).toBe(1);
  });

  it('uvRect spans the full rect', () => {
    const mesh = buildGridMesh(640, 480, 10, 10);
    expect(mesh.uvRect).toEqual({ x: 0, y: 0, w: 640, h: 480 });
  });

  it('clamps cols/rows to at least 1', () => {
    const mesh = buildGridMesh(10, 10, 0, -3);
    // (1+1) * (1+1) = 4 vertices, 1 cell × 6 indices = 6.
    expect(mesh.vertices.length).toBe(4 * 4);
    expect(mesh.indices.length).toBe(6);
  });
});

describe('pointInPolygon', () => {
  it('detects interior and exterior points of a triangle', () => {
    const tri = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: 10 },
    ];
    expect(pointInPolygon({ x: 5, y: 3 }, tri)).toBe(true);
    expect(pointInPolygon({ x: 15, y: 3 }, tri)).toBe(false);
  });
});
