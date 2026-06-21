/**
 * autoMeshAndWeight — turn an imported `ImageBitmap` into a triangulated mesh
 * suitable for `MeshDoc.{vertices,uvs,indices}`.
 *
 * Pipeline:
 *   1. ImageBitmap → ImageData (OffscreenCanvas).
 *   2. `@s2d/mesh.traceAlphaOutline` (threshold 16) → connected-component outlines.
 *   3. Pick the largest outline, run `simplifyPolygon` (Douglas-Peucker).
 *   4. `autoMesh(outline, density)` → Delaunay-triangulated mesh.
 *   5. Convert the runtime `Mesh` (interleaved [x,y,u,v]) into the document
 *      shape (`vertices[]`, `uvs[]`, `indices[]`).
 *
 * If the alpha trace fails (fully opaque, no transparent edge), we fall back
 * to a 4×4 vertex grid quad covering the bitmap.
 *
 * UVs are normalised to the bitmap rect: `u = (x - imgLeft) / imgWidth`,
 * `v = (y - imgTop) / imgHeight`. Since the mesh is built in bitmap-local
 * coordinates (origin at the bitmap top-left), `imgLeft = imgTop = 0`.
 */

import {
  autoMesh,
  buildGridMesh,
  simplifyPolygon,
  traceAlphaOutline,
  type AlphaImage,
  type Point2,
} from '@s2d/mesh';

export interface MeshGeometry {
  vertices: number[];
  uvs: number[];
  indices: number[];
}

export interface AutoMeshOptions {
  /**
   * `'alpha'` (default): trace the alpha outline → simplify → Delaunay. Good
   * for character cutouts with transparent backgrounds.
   *
   * `'grid'`: uniform NxM grid covering the full bitmap rect. Good for
   * rectangular photos or any image where you want predictable, even
   * deformation density across the whole frame (image-deform style).
   */
  mode?: 'alpha' | 'grid';
  /** Poisson sample spacing. Smaller = denser. Defaults to a size-aware value. */
  density?: number;
  /** Alpha threshold (0..255) for outline tracing. */
  alphaThreshold?: number;
  /** Douglas-Peucker simplification tolerance, in source pixels. */
  simplifyTolerance?: number;
  /** Grid columns when `mode === 'grid'`. Default 20. */
  gridCols?: number;
  /** Grid rows when `mode === 'grid'`. Default 20. */
  gridRows?: number;
}

/**
 * Read an `ImageBitmap` into a CPU-side `ImageData` via OffscreenCanvas
 * (falling back to a hidden HTMLCanvasElement when running in environments
 * without OffscreenCanvas — e.g. older Safari).
 */
export function bitmapToImageData(bitmap: ImageBitmap): ImageData {
  const w = bitmap.width;
  const h = bitmap.height;
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('autoMeshAndWeight: OffscreenCanvas 2d context unavailable');
    ctx.drawImage(bitmap, 0, 0);
    return ctx.getImageData(0, 0, w, h);
  }
  if (typeof document === 'undefined') {
    throw new Error('autoMeshAndWeight: no canvas available in this environment');
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('autoMeshAndWeight: HTMLCanvas 2d context unavailable');
  ctx.drawImage(bitmap, 0, 0);
  return ctx.getImageData(0, 0, w, h);
}

/** Heuristic default density based on the smaller image dimension. */
function defaultDensity(w: number, h: number): number {
  const min = Math.min(w, h);
  // Smaller images get a tighter grid; huge images get wider spacing so we
  // don't generate thousands of triangles. Empirically: ~24 px for 256-px
  // assets, ~48 px for 2048-px assets.
  if (min <= 128) return Math.max(12, Math.round(min / 8));
  if (min <= 512) return 24;
  if (min <= 1024) return 36;
  return Math.min(64, Math.round(min / 32));
}

/** Largest outline (by vertex count) — a reasonable proxy for "main shape". */
function pickPrimaryOutline(outlines: Point2[][]): Point2[] | null {
  let best: Point2[] | null = null;
  let bestLen = 0;
  for (const o of outlines) {
    if (o.length > bestLen) {
      bestLen = o.length;
      best = o;
    }
  }
  return best;
}

/**
 * Build a 4×4 vertex grid quad covering [0,w] × [0,h]. 16 vertices, 18
 * triangles. Used when alpha tracing fails (fully opaque image with no
 * transparent margin) — gives us enough vertices for the heat-diffusion
 * auto-weighter to produce non-degenerate falloff curves.
 */
function quadGridFallback(w: number, h: number): MeshGeometry {
  const cols = 4;
  const rows = 4;
  const vertices: number[] = [];
  const uvs: number[] = [];
  // Vertices in atlas-pixel space (0..w, 0..h), Y-down — mmp convention.
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const fx = c / (cols - 1);
      const fy = r / (rows - 1);
      vertices.push(fx * w, fy * h);
      uvs.push(fx, fy);
    }
  }
  const indices: number[] = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const cc = a + cols;
      const d = cc + 1;
      indices.push(a, b, cc, b, d, cc);
    }
  }
  return { vertices, uvs, indices };
}

/**
 * Convert a runtime `Mesh` (interleaved [x,y,u,v]) into document-shape arrays.
 * UVs are re-derived from `(x,y)` against the bitmap rect — the runtime mesh
 * already does this against its own bbox, but the document contract is
 * "normalised against the source bitmap", which is what the renderer expects
 * when sampling the asset texture.
 */
function packGeometry(
  interleaved: Float32Array,
  indices: Uint16Array,
  bitmapWidth: number,
  bitmapHeight: number,
): MeshGeometry {
  const n = interleaved.length >>> 2;
  const verts: number[] = new Array(n * 2);
  const uvs: number[] = new Array(n * 2);
  const wDen = bitmapWidth || 1;
  const hDen = bitmapHeight || 1;
  // Vertices in atlas-pixel space (0..w, 0..h), Y-down — mmp convention.
  // The renderer's scene builder handles the Y-flip into Y-up world space.
  for (let i = 0; i < n; i++) {
    const x = interleaved[i * 4] ?? 0;
    const y = interleaved[i * 4 + 1] ?? 0;
    verts[i * 2] = x;
    verts[i * 2 + 1] = y;
    uvs[i * 2] = x / wDen;
    uvs[i * 2 + 1] = y / hDen;
  }
  const tris: number[] = new Array(indices.length);
  for (let i = 0; i < indices.length; i++) tris[i] = indices[i] ?? 0;
  return { vertices: verts, uvs, indices: tris };
}

/**
 * Public entry point.
 *
 * Returns plain `number[]` arrays so callers can feed them straight into
 * `addMesh({ vertices, uvs, indices })` from `@s2d/document`.
 */
export function autoMeshAndWeight(
  bitmap: ImageBitmap,
  options: AutoMeshOptions = {},
): MeshGeometry {
  const w = bitmap.width;
  const h = bitmap.height;
  if (w === 0 || h === 0) return { vertices: [], uvs: [], indices: [] };

  // Grid mode: skip alpha tracing entirely. Used by the Image Deformer preset
  // for photo/full-rect inputs where alpha-trace would just produce a
  // rectangular perimeter and no useful interior tessellation.
  if (options.mode === 'grid') {
    const cols = Math.max(2, options.gridCols ?? 20);
    const rows = Math.max(2, options.gridRows ?? 20);
    const grid = buildGridMesh(w, h, cols, rows);
    return packGeometry(grid.vertices, grid.indices, w, h);
  }

  const density = options.density ?? defaultDensity(w, h);
  const threshold = options.alphaThreshold ?? 16;
  const tolerance = options.simplifyTolerance ?? 2;

  let imageData: ImageData | null = null;
  try {
    imageData = bitmapToImageData(bitmap);
  } catch {
    return quadGridFallback(w, h);
  }

  const alpha: AlphaImage = {
    width: imageData.width,
    height: imageData.height,
    data: imageData.data,
  };

  const outlines = traceAlphaOutline(alpha, threshold);
  const primary = pickPrimaryOutline(outlines);
  if (!primary || primary.length < 3) {
    return quadGridFallback(w, h);
  }

  const simplified = simplifyPolygon(primary, tolerance);
  if (simplified.length < 3) {
    return quadGridFallback(w, h);
  }

  const runtimeMesh = autoMesh(simplified, density);
  if (runtimeMesh.indices.length === 0 || runtimeMesh.vertices.length === 0) {
    return quadGridFallback(w, h);
  }

  return packGeometry(runtimeMesh.vertices, runtimeMesh.indices, w, h);
}
