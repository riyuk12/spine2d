/**
 * SelectTool — Blender-style selection + transform.
 *
 * - Click on a bone / mesh / slot → set primary selection.
 * - Shift+click → add to selection.
 * - Click an empty area + drag → marquee selection.
 * - With a selection, holding G/R/S enters Grab/Rotate/Scale quick-modal.
 *   In quick-modal:
 *     - Pointer movement updates the transform live.
 *     - Pressing X or Y constrains the axis.
 *     - LMB / Enter confirms; RMB / Escape cancels.
 *     - Typed digits accumulate a numeric override.
 */

import { createElement, type ReactNode } from 'react';
import { setBoneTransform, type SelectionItem, type Document, type Id, type Transform } from '@s2d/document';
import { ToolBase, type ToolContext, type ViewportPointerEvent, type ViewportKeyEvent } from './Tool.js';
import { hitTestBones, computeBoneWorldFrames } from '../hit-test.js';
import { MarqueeBox, pointInMarquee, segmentInMarquee } from '../gizmos/MarqueeBox.js';
import { TransformGizmo, type GizmoAxis, type GizmoMode } from '../gizmos/TransformGizmo.js';
import { worldToScreen } from '../coords.js';

interface DragState {
  startScreenX: number;
  startScreenY: number;
  lastScreenX: number;
  lastScreenY: number;
  startWorldX: number;
  startWorldY: number;
  /** True if marquee selection is in progress. */
  marquee: boolean;
}

interface QuickModalState {
  mode: Exclude<GizmoMode, 'idle'>;
  axis: GizmoAxis;
  /** Captured at modal entry — pivot in CSS pixels. */
  pivotScreenX: number;
  pivotScreenY: number;
  /** Captured snapshots of selected entities' starting transforms. */
  startTransforms: Map<Id, Transform>;
  /** Pointer position at modal entry, CSS pixels. */
  startCursorX: number;
  startCursorY: number;
  /** Current pointer position, CSS pixels. */
  cursorX: number;
  cursorY: number;
  /** Typed numeric override (e.g. "12.5"). */
  numeric: string;
}

const HIT_THRESHOLD_PX = 8;

export class SelectTool extends ToolBase {
  readonly id = 'select' as const;
  readonly cursor = 'default';

  private drag: DragState | null = null;
  private modal: QuickModalState | null = null;

  override activate(ctx: ToolContext): void {
    ctx.invalidateOverlay();
  }

  override deactivate(ctx: ToolContext): void {
    this.drag = null;
    this.modal = null;
    ctx.invalidateOverlay();
  }

  override onPointerDown(ev: ViewportPointerEvent, ctx: ToolContext): void {
    // Confirm quick-modal on left click; cancel on right click.
    if (this.modal) {
      if (ev.button === 0) this.commitModal(ctx);
      else if (ev.button === 2) this.cancelModal(ctx);
      return;
    }
    if (ev.button !== 0) return;

    const threshold = HIT_THRESHOLD_PX / ctx.camera.camera.zoom;
    const hit = hitTestBones(ctx.doc, ev.worldX, ev.worldY, threshold);

    if (hit) {
      const item: SelectionItem = { kind: 'bone', id: hit.boneId };
      if (ev.modifiers.shift) ctx.selection.toggle(item);
      else ctx.selection.selectOne(item);
      ctx.invalidateOverlay();
      return;
    }

    if (!ev.modifiers.shift) ctx.selection.clear();
    this.drag = {
      startScreenX: ev.screenX,
      startScreenY: ev.screenY,
      lastScreenX: ev.screenX,
      lastScreenY: ev.screenY,
      startWorldX: ev.worldX,
      startWorldY: ev.worldY,
      marquee: true,
    };
    ctx.invalidateOverlay();
  }

  override onPointerMove(ev: ViewportPointerEvent, ctx: ToolContext): void {
    if (this.modal) {
      this.modal.cursorX = ev.screenX;
      this.modal.cursorY = ev.screenY;
      this.applyModal(ctx);
      ctx.invalidateOverlay();
      return;
    }
    if (!this.drag) return;
    this.drag.lastScreenX = ev.screenX;
    this.drag.lastScreenY = ev.screenY;
    ctx.invalidateOverlay();
  }

  override onPointerUp(ev: ViewportPointerEvent, ctx: ToolContext): void {
    if (!this.drag) return;
    if (this.drag.marquee) {
      // Marquee finalises selection in world space.
      const x0 = Math.min(this.drag.startWorldX, ev.worldX);
      const x1 = Math.max(this.drag.startWorldX, ev.worldX);
      const y0 = Math.min(this.drag.startWorldY, ev.worldY);
      const y1 = Math.max(this.drag.startWorldY, ev.worldY);
      this.applyMarquee(ctx, ctx.doc, x0, y0, x1, y1, ev.modifiers.shift);
    }
    this.drag = null;
    ctx.invalidateOverlay();
  }

  override onKeyDown(ev: ViewportKeyEvent, ctx: ToolContext): void {
    if (this.modal) {
      if (ev.key === 'Escape') {
        this.cancelModal(ctx);
        return;
      }
      if (ev.key === 'Enter') {
        this.commitModal(ctx);
        return;
      }
      if (ev.key === 'x' || ev.key === 'X') {
        this.modal.axis = this.modal.axis === 'x' ? 'free' : 'x';
        this.applyModal(ctx);
        ctx.invalidateOverlay();
        return;
      }
      if (ev.key === 'y' || ev.key === 'Y') {
        this.modal.axis = this.modal.axis === 'y' ? 'free' : 'y';
        this.applyModal(ctx);
        ctx.invalidateOverlay();
        return;
      }
      if (/^[0-9.\-]$/.test(ev.key)) {
        this.modal.numeric += ev.key;
        this.applyModal(ctx);
        ctx.invalidateOverlay();
        return;
      }
      if (ev.key === 'Backspace') {
        this.modal.numeric = this.modal.numeric.slice(0, -1);
        this.applyModal(ctx);
        ctx.invalidateOverlay();
        return;
      }
      return;
    }

    if (ev.key === 'g' || ev.key === 'G') {
      this.enterModal(ctx, 'translate');
      return;
    }
    if (ev.key === 'r' || ev.key === 'R') {
      this.enterModal(ctx, 'rotate');
      return;
    }
    if (ev.key === 's' || ev.key === 'S') {
      this.enterModal(ctx, 'scale');
      return;
    }
    if (ev.key === 'Escape') {
      ctx.selection.clear();
      ctx.invalidateOverlay();
    }
  }

  override renderOverlay(ctx: ToolContext): ReactNode {
    const children: ReactNode[] = [];

    if (this.drag?.marquee) {
      children.push(
        createElement(MarqueeBox, {
          key: 'marquee',
          x0: this.drag.startScreenX,
          y0: this.drag.startScreenY,
          x1: this.drag.lastScreenX,
          y1: this.drag.lastScreenY,
        }),
      );
    }

    const primary = ctx.selection.getState().primary;
    if (primary && primary.kind === 'bone') {
      const frames = computeBoneWorldFrames(ctx.doc);
      const frame = frames.get(primary.id);
      if (frame) {
        const [sx, sy] = worldToScreen(ctx.camera.camera, frame.ox, frame.oy);
        children.push(
          createElement(TransformGizmo, {
            key: 'gizmo',
            x: sx,
            y: sy,
            mode: this.modal?.mode ?? 'idle',
            axis: this.modal?.axis ?? 'free',
            numericLabel: this.modal?.numeric || null,
          }),
        );
      }
    }

    return children;
  }

  // ---------------------------------------------------------------------------

  private applyMarquee(
    ctx: ToolContext,
    doc: Document,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    additive: boolean,
  ): void {
    const frames = computeBoneWorldFrames(doc);
    const picked: SelectionItem[] = [];
    for (const [id, frame] of frames) {
      if (segmentInMarquee(frame.ox, frame.oy, frame.tx, frame.ty, x0, y0, x1, y1)) {
        picked.push({ kind: 'bone', id });
      } else if (pointInMarquee(frame.ox, frame.oy, x0, y0, x1, y1)) {
        picked.push({ kind: 'bone', id });
      }
    }
    if (additive) {
      for (const item of picked) ctx.selection.add(item);
    } else {
      ctx.selection.setAll(picked);
    }
  }

  private enterModal(ctx: ToolContext, mode: Exclude<GizmoMode, 'idle'>): void {
    const primary = ctx.selection.getState().primary;
    if (!primary || primary.kind !== 'bone') return;
    const bone = ctx.doc.skeleton.bones[primary.id];
    if (!bone) return;
    const frames = computeBoneWorldFrames(ctx.doc);
    const frame = frames.get(primary.id);
    if (!frame) return;
    const [sx, sy] = worldToScreen(ctx.camera.camera, frame.ox, frame.oy);
    const startTransforms = new Map<Id, Transform>();
    for (const sel of ctx.selection.all()) {
      if (sel.kind !== 'bone') continue;
      const b = ctx.doc.skeleton.bones[sel.id];
      if (b) startTransforms.set(sel.id, cloneTransform(b.bind));
    }
    this.modal = {
      mode,
      axis: 'free',
      pivotScreenX: sx,
      pivotScreenY: sy,
      startTransforms,
      startCursorX: sx,
      startCursorY: sy,
      cursorX: sx,
      cursorY: sy,
      numeric: '',
    };
    ctx.invalidateOverlay();
  }

  private applyModal(ctx: ToolContext): void {
    if (!this.modal) return;
    const m = this.modal;
    const dxPx = m.cursorX - m.startCursorX;
    const dyPx = m.cursorY - m.startCursorY;
    const zoom = ctx.camera.camera.zoom;
    const numericOverride = parseFloat(m.numeric);
    const hasNumeric = !Number.isNaN(numericOverride);

    for (const [id, start] of m.startTransforms) {
      if (m.mode === 'translate') {
        let wx = dxPx / zoom;
        let wy = -dyPx / zoom;
        if (m.axis === 'x') wy = 0;
        else if (m.axis === 'y') wx = 0;
        if (hasNumeric) {
          if (m.axis === 'x') wx = numericOverride;
          else if (m.axis === 'y') wy = numericOverride;
        }
        ctx.document.dispatch(
          setBoneTransform({
            id,
            bind: {
              position: [start.position[0] + wx, start.position[1] + wy],
            },
          }),
        );
      } else if (m.mode === 'rotate') {
        const a0 = Math.atan2(m.startCursorY - m.pivotScreenY, m.startCursorX - m.pivotScreenX);
        const a1 = Math.atan2(m.cursorY - m.pivotScreenY, m.cursorX - m.pivotScreenX);
        let drot = -(a1 - a0); // screen y is flipped → invert sign for world
        if (hasNumeric) drot = (numericOverride * Math.PI) / 180;
        ctx.document.dispatch(
          setBoneTransform({
            id,
            bind: { rotation: start.rotation + drot },
          }),
        );
      } else if (m.mode === 'scale') {
        const d0 = Math.hypot(m.startCursorX - m.pivotScreenX, m.startCursorY - m.pivotScreenY) || 1;
        const d1 = Math.hypot(m.cursorX - m.pivotScreenX, m.cursorY - m.pivotScreenY);
        let factor = d1 / d0;
        if (hasNumeric) factor = numericOverride;
        const sx = m.axis === 'y' ? start.scale[0] : start.scale[0] * factor;
        const sy = m.axis === 'x' ? start.scale[1] : start.scale[1] * factor;
        ctx.document.dispatch(
          setBoneTransform({ id, bind: { scale: [sx, sy] } }),
        );
      }
    }
  }

  private commitModal(ctx: ToolContext): void {
    this.modal = null;
    ctx.invalidateOverlay();
  }

  private cancelModal(ctx: ToolContext): void {
    if (!this.modal) return;
    // Restore starting transforms.
    for (const [id, t] of this.modal.startTransforms) {
      ctx.document.dispatch(setBoneTransform({ id, bind: t }));
    }
    this.modal = null;
    ctx.invalidateOverlay();
  }
}

function cloneTransform(t: Transform): Transform {
  return {
    position: [t.position[0], t.position[1]],
    rotation: t.rotation,
    scale: [t.scale[0], t.scale[1]],
    shear: [t.shear[0], t.shear[1]],
  };
}
