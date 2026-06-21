/**
 * KnifeTool — drop polygon vertices on the canvas to author a closed outline.
 *
 * Each left-click drops a vertex at the cursor's world position. The tool
 * preview-draws a dashed segment from the last vertex to the cursor.
 *
 *   - Enter            → close the polygon (requires ≥3 vertices)
 *   - Click on the
 *     first vertex     → close the polygon (requires ≥3 vertices)
 *   - Escape           → cancel & clear, fires `onCancel`
 *   - Tool switch      → silent reset, does NOT fire `onClose`
 *
 * On close the tool emits `onClose(outline)` where `outline` is a flat
 * `[x0,y0,x1,y1,...]` array in world coordinates. The consumer is
 * responsible for converting that outline into a mesh / cut operation.
 */

import { createElement, type ReactNode } from 'react';
import {
  ToolBase,
  type ToolContext,
  type ViewportKeyEvent,
  type ViewportPointerEvent,
} from './Tool.js';
import { worldToScreen } from '../coords.js';

/** Snap radius in CSS pixels — converted to world units via `1 / camera.zoom`. */
const SNAP_PX = 10;

export interface KnifeToolOptions {
  onClose?: ((outline: number[]) => void) | null;
  onCancel?: (() => void) | null;
}

export class KnifeTool extends ToolBase {
  readonly id = 'knife' as const;
  readonly cursor = 'crosshair';

  /** Settable at runtime; the editor wires this. */
  onClose: ((outline: number[]) => void) | null = null;
  onCancel: (() => void) | null = null;

  /** Flat world-space vertex array `[x0,y0,x1,y1,...]`. */
  private points: number[] = [];
  /** Last known cursor position in world coords (for preview segment).
   *  Renamed from `cursor` to avoid colliding with the inherited
   *  `Tool.cursor: string` (CSS cursor name) field. */
  private hoverPos: { x: number; y: number } | null = null;

  constructor(opts?: KnifeToolOptions) {
    super();
    if (opts?.onClose !== undefined) this.onClose = opts.onClose;
    if (opts?.onCancel !== undefined) this.onCancel = opts.onCancel;
  }

  /** ToolManager calls this when the user switches away. Silent reset. */
  override deactivate(_ctx: ToolContext): void {
    this.points = [];
    this.hoverPos = null;
  }

  override onPointerDown(ev: ViewportPointerEvent, ctx: ToolContext): void {
    if (ev.button !== 0) return;

    // Close gesture: click on the first vertex when we already have ≥3 verts.
    if (this.points.length >= 6) {
      const x0 = this.points[0]!;
      const y0 = this.points[1]!;
      const snap = SNAP_PX / ctx.camera.camera.zoom;
      if (Math.hypot(ev.worldX - x0, ev.worldY - y0) <= snap) {
        this.closeAndReset(ctx);
        return;
      }
    }

    // Otherwise: append a new vertex.
    this.points.push(ev.worldX, ev.worldY);
    ctx.invalidateOverlay();
  }

  override onPointerMove(ev: ViewportPointerEvent, ctx: ToolContext): void {
    this.hoverPos = { x: ev.worldX, y: ev.worldY };
    ctx.invalidateOverlay();
  }

  override onKeyDown(ev: ViewportKeyEvent, ctx: ToolContext): void {
    if (ev.key === 'Enter') {
      if (this.points.length >= 6) this.closeAndReset(ctx);
      return;
    }
    if (ev.key === 'Escape') {
      this.points = [];
      this.hoverPos = null;
      ctx.invalidateOverlay();
      this.onCancel?.();
    }
  }

  override renderOverlay(ctx: ToolContext): ReactNode {
    if (this.points.length === 0 && !this.hoverPos) return null;

    const cam = ctx.camera.camera;
    const children: ReactNode[] = [];

    // Convert all vertex world coords to screen pixels up front.
    const screenPts: Array<[number, number]> = [];
    for (let i = 0; i < this.points.length; i += 2) {
      screenPts.push(worldToScreen(cam, this.points[i]!, this.points[i + 1]!));
    }

    // Edges between consecutive vertices.
    for (let i = 1; i < screenPts.length; i++) {
      const a = screenPts[i - 1]!;
      const b = screenPts[i]!;
      children.push(
        createElement('line', {
          key: `e${i}`,
          x1: a[0],
          y1: a[1],
          x2: b[0],
          y2: b[1],
          stroke: '#80e6ff',
          strokeWidth: 2,
        }),
      );
    }

    // Dashed preview segment from the last vertex to the cursor.
    if (this.hoverPos && screenPts.length >= 1) {
      const last = screenPts[screenPts.length - 1]!;
      const c = worldToScreen(cam, this.hoverPos.x, this.hoverPos.y);
      children.push(
        createElement('line', {
          key: 'preview',
          x1: last[0],
          y1: last[1],
          x2: c[0],
          y2: c[1],
          stroke: '#80e6ff',
          strokeWidth: 2,
          strokeDasharray: '4 4',
        }),
      );
    }

    // First-vertex snap highlight when we're ready to close.
    const canClose = this.points.length >= 6 && this.hoverPos !== null;
    const firstHot = canClose
      ? Math.hypot(
          this.hoverPos!.x - this.points[0]!,
          this.hoverPos!.y - this.points[1]!,
        ) <= SNAP_PX / cam.zoom
      : false;

    // Vertex handles.
    for (let i = 0; i < screenPts.length; i++) {
      const [sx, sy] = screenPts[i]!;
      const isFirstHighlight = i === 0 && firstHot;
      children.push(
        createElement('circle', {
          key: `v${i}`,
          cx: sx,
          cy: sy,
          r: isFirstHighlight ? 6 : 4,
          fill: isFirstHighlight ? '#80e6ff' : '#3aa0ff',
          stroke: '#15171c',
          strokeWidth: 1,
        }),
      );
    }

    return createElement('g', { key: 'knife' }, ...children);
  }

  private closeAndReset(ctx: ToolContext): void {
    const outline = this.points.slice();
    this.points = [];
    this.hoverPos = null;
    ctx.invalidateOverlay();
    this.onClose?.(outline);
  }
}
