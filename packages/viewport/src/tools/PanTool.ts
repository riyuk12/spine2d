/**
 * PanTool — the basic hand tool. Activated by H, or implicitly by holding
 * space (handled by the CameraController + Viewport).
 */

import { ToolBase, type ToolContext, type ViewportPointerEvent } from './Tool.js';

interface DragState {
  active: boolean;
  pointerId: number;
}

export class PanTool extends ToolBase {
  readonly id = 'pan' as const;
  readonly cursor = 'grab';

  private drag: DragState | null = null;

  override onPointerDown(ev: ViewportPointerEvent, _ctx: ToolContext): void {
    if (ev.button !== 0) return;
    this.drag = { active: true, pointerId: ev.pointerId };
  }

  override onPointerMove(ev: ViewportPointerEvent, ctx: ToolContext): void {
    if (!this.drag) return;
    ctx.camera.pan(ev.deltaX, ev.deltaY);
    ctx.invalidateOverlay();
  }

  override onPointerUp(_ev: ViewportPointerEvent, _ctx: ToolContext): void {
    this.drag = null;
  }
}
