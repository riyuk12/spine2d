/**
 * Blend-tree evaluation.
 *
 * A blend tree maps one or two numeric inputs to a weighted set of animations.
 * Two flavors are supported:
 *
 *   1D blend (BlendTree1D) — typical use case: a `speed` input transitioning
 *   between idle / walk / run animations. Nodes are sorted by value and the
 *   evaluator picks the two neighbours bracketing the input, lerping between
 *   them.
 *
 *   2D blend (BlendTree2D) — directional locomotion (e.g. 8-way analog
 *   movement). Nodes are placed at arbitrary 2D positions and evaluated using
 *   a gradient-band (barycentric) approach: triangulate the node set, find
 *   the triangle containing the input, and emit barycentric weights for its
 *   three vertices. Points outside the convex hull fall back to the nearest
 *   edge.
 *
 * Both evaluators return `{ animationIds, weights }` so the runtime can
 * forward them straight to the mixer.
 *
 * Evaluation is allocation-free given caller-owned scratch buffers, but to
 * keep the API simple the public functions accept an optional `out` parameter
 * and fall back to allocating fresh arrays when not supplied. The runtime
 * always passes `out` to avoid garbage on the hot path.
 */

export interface BlendTreeNode1D {
  value: number;
  animationId: string;
}

export interface BlendTree1D {
  id: string;
  kind: '1d';
  inputId: string;
  nodes: BlendTreeNode1D[];
}

export interface BlendTreeNode2D {
  x: number;
  y: number;
  animationId: string;
}

export interface BlendTree2D {
  id: string;
  kind: '2d';
  inputIdX: string;
  inputIdY: string;
  nodes: BlendTreeNode2D[];
}

export type BlendTree = BlendTree1D | BlendTree2D;

export interface BlendResult {
  animationIds: string[];
  weights: number[];
}

/**
 * 1D blend: linear interpolation between the two nodes whose `value` brackets
 * `inputValue`. The node list must be non-empty. Out-of-range inputs are
 * clamped to the nearest endpoint (no extrapolation).
 *
 * The result always contains 1 or 2 animation ids — exactly 1 when the input
 * coincides with a node (or is outside the range), and exactly 2 when
 * interpolating between two distinct neighbours.
 */
export function evaluateBlendTree1D(
  tree: BlendTree1D,
  inputValue: number,
  out?: BlendResult,
): BlendResult {
  const result = out ?? { animationIds: [], weights: [] };
  result.animationIds.length = 0;
  result.weights.length = 0;

  const nodes = tree.nodes;
  if (nodes.length === 0) return result;

  // Sort by value just-in-time. We assume callers usually author trees in
  // order, so this is a stable insertion-style sort cost.
  const sorted = nodes.slice().sort((a, b) => a.value - b.value);

  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;

  if (inputValue <= first.value) {
    result.animationIds.push(first.animationId);
    result.weights.push(1);
    return result;
  }
  if (inputValue >= last.value) {
    result.animationIds.push(last.animationId);
    result.weights.push(1);
    return result;
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i]!;
    const b = sorted[i + 1]!;
    if (inputValue >= a.value && inputValue <= b.value) {
      const span = b.value - a.value;
      if (span <= 0) {
        result.animationIds.push(a.animationId);
        result.weights.push(1);
        return result;
      }
      const t = (inputValue - a.value) / span;
      if (t <= 0) {
        result.animationIds.push(a.animationId);
        result.weights.push(1);
      } else if (t >= 1) {
        result.animationIds.push(b.animationId);
        result.weights.push(1);
      } else {
        result.animationIds.push(a.animationId);
        result.weights.push(1 - t);
        result.animationIds.push(b.animationId);
        result.weights.push(t);
      }
      return result;
    }
  }

  // Fallback (shouldn't be reached given the clamps above).
  result.animationIds.push(first.animationId);
  result.weights.push(1);
  return result;
}

/**
 * Signed triangle area (× 2). Sign indicates winding.
 */
function tri2(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

/**
 * Barycentric coordinates of (px, py) wrt triangle abc. Returns [u, v, w] with
 * u+v+w = 1; entry is negative when the point lies outside the corresponding
 * edge. Returns null for degenerate triangles.
 */
function barycentric(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  px: number,
  py: number,
): [number, number, number] | null {
  const denom = tri2(ax, ay, bx, by, cx, cy);
  if (Math.abs(denom) < 1e-12) return null;
  const u = tri2(px, py, bx, by, cx, cy) / denom;
  const v = tri2(ax, ay, px, py, cx, cy) / denom;
  const w = 1 - u - v;
  return [u, v, w];
}

/**
 * Project (px, py) onto segment (ax,ay)-(bx,by). Returns parameter `t` in
 * [0, 1] along the segment.
 */
function projectOntoSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  px: number,
  py: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 0) return 0;
  const t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t;
}

/**
 * 2D blend via the gradient-band / barycentric approach. The node set is
 * triangulated by enumerating every triple and the first triangle that
 * contains the input point (with all-non-negative barycentrics) wins. This is
 * O(n³) but `n` is small in practice (typically ≤ 12 for a directional blend)
 * and avoids pulling in a Delaunay dependency.
 *
 * Fallback when no triangle contains the point:
 *   - 1 node      → that node with weight 1.
 *   - 2+ nodes    → project onto the closest edge and lerp its endpoints.
 */
export function evaluateBlendTree2D(
  tree: BlendTree2D,
  x: number,
  y: number,
  out?: BlendResult,
): BlendResult {
  const result = out ?? { animationIds: [], weights: [] };
  result.animationIds.length = 0;
  result.weights.length = 0;

  const nodes = tree.nodes;
  if (nodes.length === 0) return result;
  if (nodes.length === 1) {
    result.animationIds.push(nodes[0]!.animationId);
    result.weights.push(1);
    return result;
  }
  if (nodes.length === 2) {
    const a = nodes[0]!;
    const b = nodes[1]!;
    const t = projectOntoSegment(a.x, a.y, b.x, b.y, x, y);
    if (t <= 0) {
      result.animationIds.push(a.animationId);
      result.weights.push(1);
    } else if (t >= 1) {
      result.animationIds.push(b.animationId);
      result.weights.push(1);
    } else {
      result.animationIds.push(a.animationId);
      result.weights.push(1 - t);
      result.animationIds.push(b.animationId);
      result.weights.push(t);
    }
    return result;
  }

  // Look for any triangle containing the point.
  const n = nodes.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = j + 1; k < n; k++) {
        const a = nodes[i]!;
        const b = nodes[j]!;
        const c = nodes[k]!;
        const bary = barycentric(a.x, a.y, b.x, b.y, c.x, c.y, x, y);
        if (bary === null) continue;
        const [u, v, w] = bary;
        const eps = -1e-9;
        if (u >= eps && v >= eps && w >= eps) {
          // Clamp tiny negatives caused by floating-point drift.
          const cu = Math.max(0, u);
          const cv = Math.max(0, v);
          const cw = Math.max(0, w);
          const total = cu + cv + cw || 1;
          if (cu > 0) {
            result.animationIds.push(a.animationId);
            result.weights.push(cu / total);
          }
          if (cv > 0) {
            result.animationIds.push(b.animationId);
            result.weights.push(cv / total);
          }
          if (cw > 0) {
            result.animationIds.push(c.animationId);
            result.weights.push(cw / total);
          }
          return result;
        }
      }
    }
  }

  // Point is outside the convex hull — project onto the closest edge.
  let bestDistSq = Infinity;
  let bestA = nodes[0]!;
  let bestB = nodes[1]!;
  let bestT = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = nodes[i]!;
      const b = nodes[j]!;
      const t = projectOntoSegment(a.x, a.y, b.x, b.y, x, y);
      const px = a.x + (b.x - a.x) * t;
      const py = a.y + (b.y - a.y) * t;
      const dx = px - x;
      const dy = py - y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestA = a;
        bestB = b;
        bestT = t;
      }
    }
  }

  if (bestT <= 0) {
    result.animationIds.push(bestA.animationId);
    result.weights.push(1);
  } else if (bestT >= 1) {
    result.animationIds.push(bestB.animationId);
    result.weights.push(1);
  } else {
    result.animationIds.push(bestA.animationId);
    result.weights.push(1 - bestT);
    result.animationIds.push(bestB.animationId);
    result.weights.push(bestT);
  }
  return result;
}
