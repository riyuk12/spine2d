/**
 * Pure canvas drawing for keyframe diamonds.
 *
 * The dope sheet renders potentially thousands of keyframes — DOM is out.
 * Everything in this file is canvas2d only and has no React imports so it
 * can be tested with a stub `CanvasRenderingContext2D`.
 *
 * Color is picked from theme tokens at the call site (we don't read CSS
 * vars in pure code — the React layer resolves the values and passes them
 * in via `KeyframeTheme`).
 */

import type { KeyframeDoc, TrackDoc, InterpolationType } from '@s2d/document';
import { timeToPx, type Viewport } from './viewport.js';

export interface KeyframeTheme {
  /** Diamond fill for a normal (unselected) keyframe. */
  fill: string;
  /** Stroke for unselected keyframes. */
  stroke: string;
  /** Fill for selected keyframes. */
  selectedFill: string;
  /** Stroke for selected keyframes. */
  selectedStroke: string;
  /** Map interpolation type → accent color (used for the small dot inside). */
  interpColor: Record<InterpolationType, string>;
  /** Background color for the row stripe (alternate every other track). */
  rowBgEven: string;
  rowBgOdd: string;
  /** Color of the per-track baseline. */
  rowLine: string;
}

export const DIAMOND_HALF = 5; // half-diagonal of a diamond in CSS pixels
export const ROW_HEIGHT = 22;

export interface RenderRow {
  /** Y origin in the dope-sheet canvas (top-left of row). */
  y: number;
  height: number;
  track: TrackDoc;
  keyframes: KeyframeDoc[];
  /** True if the entire row is currently picked in the entity selection. */
  highlighted?: boolean;
}

export interface RenderRequest {
  ctx: CanvasRenderingContext2D;
  /** CSS-pixel size of the canvas (devicePixelRatio is applied separately). */
  width: number;
  height: number;
  viewport: Viewport;
  rows: readonly RenderRow[];
  /** Selected (trackId, keyframeId) lookup. */
  isSelected: (trackId: string, keyframeId: string) => boolean;
  theme: KeyframeTheme;
}

/** Draw a diamond centered at (cx, cy). Caller sets fill/stroke styles. */
export function drawDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  half: number = DIAMOND_HALF,
): void {
  ctx.beginPath();
  ctx.moveTo(cx, cy - half);
  ctx.lineTo(cx + half, cy);
  ctx.lineTo(cx, cy + half);
  ctx.lineTo(cx - half, cy);
  ctx.closePath();
}

/** Map a screen-x to time and back to find which keyframe (if any) was hit. */
export function pickKeyframe(
  viewport: Viewport,
  rows: readonly RenderRow[],
  pxX: number,
  pxY: number,
  half: number = DIAMOND_HALF,
): { row: RenderRow; keyframe: KeyframeDoc } | null {
  for (const row of rows) {
    if (pxY < row.y || pxY > row.y + row.height) continue;
    const cy = row.y + row.height / 2;
    for (const kf of row.keyframes) {
      const cx = timeToPx(viewport, kf.time);
      // Diamond hit-test: |dx| + |dy| <= half
      if (Math.abs(pxX - cx) + Math.abs(pxY - cy) <= half) {
        return { row, keyframe: kf };
      }
    }
  }
  return null;
}

/**
 * Pick all keyframes whose center lies inside the screen-space rect
 * [x0,y0]–[x1,y1]. Used for marquee select.
 */
export function pickKeyframesInRect(
  viewport: Viewport,
  rows: readonly RenderRow[],
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): { trackId: string; keyframeId: string }[] {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const hits: { trackId: string; keyframeId: string }[] = [];
  for (const row of rows) {
    const cy = row.y + row.height / 2;
    if (cy < minY || cy > maxY) continue;
    for (const kf of row.keyframes) {
      const cx = timeToPx(viewport, kf.time);
      if (cx >= minX && cx <= maxX) {
        hits.push({ trackId: row.track.id, keyframeId: kf.id });
      }
    }
  }
  return hits;
}

/** Render the dope-sheet rows + their keyframes into a 2d context. */
export function renderDopeSheet(req: RenderRequest): void {
  const { ctx, width, height, viewport, rows, isSelected, theme } = req;

  ctx.clearRect(0, 0, width, height);

  // Row stripes + baselines.
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    ctx.fillStyle = i % 2 === 0 ? theme.rowBgEven : theme.rowBgOdd;
    ctx.fillRect(0, row.y, width, row.height);
    ctx.fillStyle = theme.rowLine;
    ctx.fillRect(0, row.y + row.height - 1, width, 1);
  }

  // Diamonds.
  ctx.lineWidth = 1;
  for (const row of rows) {
    const cy = row.y + row.height / 2;
    for (const kf of row.keyframes) {
      const cx = timeToPx(viewport, kf.time);
      if (cx < -DIAMOND_HALF || cx > width + DIAMOND_HALF) continue;
      const selected = isSelected(row.track.id, kf.id);
      ctx.fillStyle = selected ? theme.selectedFill : theme.fill;
      ctx.strokeStyle = selected ? theme.selectedStroke : theme.stroke;
      drawDiamond(ctx, cx, cy);
      ctx.fill();
      ctx.stroke();
      // Tiny center dot colored by interpolation type.
      ctx.fillStyle = theme.interpColor[kf.interpolation];
      ctx.fillRect(cx - 1, cy - 1, 2, 2);
    }
  }
}

/** Color for a track property type — used by TrackList left panel. */
export function colorForTrack(track: TrackDoc): string {
  const t = track.target;
  switch (t.kind) {
    case 'bone':
      if (t.property === 'rotate') return 'var(--s2d-bone)';
      if (t.property === 'translateX' || t.property === 'translateY')
        return 'var(--s2d-accent)';
      return 'var(--s2d-mesh)';
    case 'slot-color':
      return 'var(--s2d-warn)';
    case 'slot-attachment':
      return 'var(--s2d-info)';
    case 'deform':
      return 'var(--s2d-mesh)';
    case 'draw-order':
      return 'var(--s2d-text-2)';
    case 'event':
      return 'var(--s2d-error)';
    default:
      return 'var(--s2d-text-2)';
  }
}
