/**
 * Snap helpers.
 *
 * `snapPoint` quantises a world-space point to the nearest target within
 * `threshold` world units. Targets are typed so callers (and overlays) can
 * report what was hit (drawing the snap indicator, etc.).
 */

export type Point = readonly [number, number];

export type SnapTargetKind = 'grid' | 'vertex' | 'bone-tip' | 'bone-head' | 'midpoint';

export interface SnapTarget {
  kind: SnapTargetKind;
  point: Point;
}

export interface SnapResult {
  point: Point;
  /** The target we snapped to, or `null` if we kept the original point. */
  target: SnapTarget | null;
  /** Distance from the input point to the snapped point (world units). */
  distance: number;
}

export interface SnapOptions {
  threshold: number;
  /** Pre-baked specific targets (vertices, bone tips, midpoints, ...). */
  targets?: ReadonlyArray<SnapTarget>;
  /** Grid spacing in world units. <=0 disables grid snapping. */
  gridSize?: number;
}

/**
 * Snap a point to the nearest target. The grid is checked synthetically so
 * we don't have to enumerate every cell. Discrete `targets` beat the grid
 * at equal distance, which matches Blender / Figma behaviour.
 */
export function snapPoint(p: Point, options: SnapOptions): SnapResult {
  const { threshold, targets, gridSize } = options;
  const px = p[0];
  const py = p[1];

  let best: SnapTarget | null = null;
  let bestDist = threshold;

  if (targets) {
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i]!;
      const dx = t.point[0] - px;
      const dy = t.point[1] - py;
      const d = Math.hypot(dx, dy);
      if (d < bestDist) {
        bestDist = d;
        best = t;
      }
    }
  }

  if (gridSize && gridSize > 0) {
    const gx = Math.round(px / gridSize) * gridSize;
    const gy = Math.round(py / gridSize) * gridSize;
    const d = Math.hypot(gx - px, gy - py);
    // Grid only wins on strict less-than so discrete targets are preferred.
    if (d < bestDist) {
      bestDist = d;
      best = { kind: 'grid', point: [gx, gy] };
    }
  }

  if (best) {
    return { point: best.point, target: best, distance: bestDist };
  }
  return { point: p, target: null, distance: 0 };
}

/**
 * Build snap targets from a flat `vertices` array of `[x0,y0,x1,y1,...]`.
 * Returned array is fresh — callers may mutate it freely.
 */
export function targetsFromVertices(
  vertices: ArrayLike<number>,
  kind: SnapTargetKind = 'vertex',
): SnapTarget[] {
  const out: SnapTarget[] = [];
  for (let i = 0; i + 1 < vertices.length; i += 2) {
    out.push({ kind, point: [vertices[i]!, vertices[i + 1]!] });
  }
  return out;
}
