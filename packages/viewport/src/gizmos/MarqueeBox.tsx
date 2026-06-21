/**
 * Selection marquee — a dashed rectangle drawn on the SVG overlay while a
 * SelectTool drag is in progress.
 */

import type { JSX } from 'react';

export interface MarqueeBoxProps {
  /** All coords are in CSS pixels (overlay space). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Optional CSS classes for theming. */
  className?: string;
}

export function MarqueeBox(props: MarqueeBoxProps): JSX.Element {
  const x = Math.min(props.x0, props.x1);
  const y = Math.min(props.y0, props.y1);
  const w = Math.abs(props.x1 - props.x0);
  const h = Math.abs(props.y1 - props.y0);
  return (
    <rect
      className={props.className}
      x={x}
      y={y}
      width={w}
      height={h}
      fill="rgba(80, 160, 255, 0.10)"
      stroke="rgba(80, 160, 255, 0.85)"
      strokeWidth={1}
      strokeDasharray="4 3"
      shapeRendering="crispEdges"
      pointerEvents="none"
    />
  );
}

/**
 * AABB containment check used by the SelectTool to decide which items
 * are inside the marquee. Both rect and point are in the same coord
 * space (caller chooses world or screen).
 */
export function pointInMarquee(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): boolean {
  const lo_x = Math.min(x0, x1);
  const hi_x = Math.max(x0, x1);
  const lo_y = Math.min(y0, y1);
  const hi_y = Math.max(y0, y1);
  return px >= lo_x && px <= hi_x && py >= lo_y && py <= hi_y;
}

/**
 * Segment-AABB overlap test (bones are line segments, the marquee is an
 * axis-aligned box). Returns true if any part of the segment intersects
 * — Liang-Barsky style.
 */
export function segmentInMarquee(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): boolean {
  const lo_x = Math.min(x0, x1);
  const hi_x = Math.max(x0, x1);
  const lo_y = Math.min(y0, y1);
  const hi_y = Math.max(y0, y1);

  if (pointInMarquee(ax, ay, lo_x, lo_y, hi_x, hi_y)) return true;
  if (pointInMarquee(bx, by, lo_x, lo_y, hi_x, hi_y)) return true;

  // Parametric clipping
  const dx = bx - ax;
  const dy = by - ay;
  let tEnter = 0;
  let tExit = 1;
  const ps = [-dx, dx, -dy, dy];
  const qs = [ax - lo_x, hi_x - ax, ay - lo_y, hi_y - ay];
  for (let i = 0; i < 4; i++) {
    const p = ps[i]!;
    const q = qs[i]!;
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) {
        if (t > tExit) return false;
        if (t > tEnter) tEnter = t;
      } else {
        if (t < tEnter) return false;
        if (t < tExit) tExit = t;
      }
    }
  }
  return tEnter <= tExit;
}
