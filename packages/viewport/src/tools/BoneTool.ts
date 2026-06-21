/**
 * BoneTool — create bones by click-dragging from head → tail.
 *
 * Parent resolution (first match wins):
 *   1. Click-drag from inside snap distance of an existing bone's TIP →
 *      chain a child from that tip (snaps head to the tip).
 *   2. Shift+click inside snap distance of an existing bone's HEAD →
 *      branch a sibling (snaps head to the head).
 *   3. Otherwise: parent the new bone to the **active bone selection**,
 *      if any. The head stays at the click point (we don't drag it to
 *      the parent's tip). The new bone is auto-selected after creation
 *      so successive strokes chain naturally.
 *   4. Hold Alt to force a root bone (no parent), even when a bone is
 *      selected.
 *
 * Collection routing
 * ------------------
 * Each imported image lives in its own collection (see
 * `apps/editor/src/adapters/assetAdapter.ts`). When the user chains a child
 * bone onto an existing bone, we propagate the parent's `collectionId` so
 * the new bone joins the same data-block. For drags into empty space we
 * pick the active selection's collection if there is one, otherwise we
 * leave `collectionId` undefined and let the document layer fall back to
 * the first collection (the legacy behaviour).
 *
 * The actual mesh re-weighting is done by `autoRemeshHook.ts` in
 * `apps/editor` — it subscribes to the document store and reacts to every
 * `bone/add` (and friends) by recomputing weights for every mesh in the
 * affected collection. BoneTool itself stays viewport-only.
 */

import { createElement, type ReactNode } from 'react';
import { addBone, newId, type Id } from '@s2d/document';
import { ToolBase, type ToolContext, type ViewportPointerEvent, type ViewportKeyEvent } from './Tool.js';
import { computeBoneWorldFrames } from '../hit-test.js';
import { worldToScreen } from '../coords.js';

interface DraftState {
  parentId: Id | null;
  /** World-space head (where the drag started). */
  headX: number;
  headY: number;
  /** World-space tip (latest pointer). */
  tipX: number;
  tipY: number;
}

const TIP_SNAP_THRESHOLD_PX = 10;

export class BoneTool extends ToolBase {
  readonly id = 'bone' as const;
  readonly cursor = 'crosshair';

  private draft: DraftState | null = null;

  override onPointerDown(ev: ViewportPointerEvent, ctx: ToolContext): void {
    if (ev.button !== 0) return;

    // Snap head to nearest existing bone tip if close.
    const frames = computeBoneWorldFrames(ctx.doc);
    let parentId: Id | null = null;
    let headX = ev.worldX;
    let headY = ev.worldY;
    const snapDist = TIP_SNAP_THRESHOLD_PX / ctx.camera.camera.zoom;
    let bestDist = snapDist;
    for (const [id, frame] of frames) {
      const d = Math.hypot(frame.tx - ev.worldX, frame.ty - ev.worldY);
      if (d <= bestDist) {
        bestDist = d;
        parentId = id;
        headX = frame.tx;
        headY = frame.ty;
      }
    }
    if (ev.modifiers.shift) {
      // Branch: snap to head instead.
      bestDist = snapDist;
      for (const [id, frame] of frames) {
        const d = Math.hypot(frame.ox - ev.worldX, frame.oy - ev.worldY);
        if (d <= bestDist) {
          bestDist = d;
          parentId = id;
          headX = frame.ox;
          headY = frame.oy;
        }
      }
    }

    // If no tip/head snap and no force-root modifier (Alt), default the
    // parent to the active bone selection. This matches Blender/Spine:
    // successive bone strokes chain off the last-selected bone unless the
    // user holds Alt for a fresh root. The new bone's head stays at the
    // click point — we don't drag it to the parent's tip, because that
    // would feel surprising for a "draw bone here" gesture.
    if (parentId === null && !ev.modifiers.alt) {
      for (const item of ctx.selection.all()) {
        if (item.kind === 'bone' && ctx.doc.skeleton.bones[item.id]) {
          parentId = item.id;
          break;
        }
      }
    }

    this.draft = {
      parentId,
      headX,
      headY,
      tipX: ev.worldX,
      tipY: ev.worldY,
    };
    ctx.invalidateOverlay();
  }

  override onPointerMove(ev: ViewportPointerEvent, ctx: ToolContext): void {
    if (!this.draft) return;
    this.draft.tipX = ev.worldX;
    this.draft.tipY = ev.worldY;
    ctx.invalidateOverlay();
  }

  override onPointerUp(ev: ViewportPointerEvent, ctx: ToolContext): void {
    if (!this.draft) return;
    const dx = this.draft.tipX - this.draft.headX;
    const dy = this.draft.tipY - this.draft.headY;
    const length = Math.hypot(dx, dy);
    // Compute local transform relative to parent (if any).
    let localX = this.draft.headX;
    let localY = this.draft.headY;
    let rotation = Math.atan2(dy, dx);
    if (this.draft.parentId) {
      const frames = computeBoneWorldFrames(ctx.doc);
      const pframe = frames.get(this.draft.parentId);
      if (pframe) {
        const c = Math.cos(-pframe.rotation);
        const s = Math.sin(-pframe.rotation);
        const rx = this.draft.headX - pframe.ox;
        const ry = this.draft.headY - pframe.oy;
        localX = (c * rx - s * ry) / (pframe.scaleX || 1);
        localY = (s * rx + c * ry) / (pframe.scaleY || 1);
        rotation = rotation - pframe.rotation;
      }
    }
    if (length > 1e-3) {
      // Inherit the parent's collection so the new bone joins the same
      // data-block. If there's no parent we try the selection's collection;
      // failing that we omit collectionId entirely and let the document
      // layer pick the first collection (legacy default).
      const collectionId = resolveCollectionIdForNewBone(ctx, this.draft.parentId);
      // Pre-mint the id so we can select the freshly-created bone — every
      // subsequent stroke chains off it unless the user holds Alt to
      // force a root.
      const newBoneId = newId();
      ctx.document.dispatch(
        addBone({
          id: newBoneId,
          name: nextBoneName(ctx),
          parentId: this.draft.parentId,
          ...(collectionId ? { collectionId } : {}),
          bind: {
            position: [localX, localY],
            rotation,
            scale: [1, 1],
            shear: [0, 0],
          },
          length,
        }),
      );
      ctx.selection.selectOne({ kind: 'bone', id: newBoneId });
      // The auto-remesh hook (installed in apps/editor `main.tsx`) sees
      // the `bone/add` commit on the store and dispatches `setMeshWeights`
      // for every mesh in `collectionId`, so the viewport rebinds without
      // any extra plumbing here.
    }
    this.draft = null;
    ctx.invalidateOverlay();
    void ev;
  }

  override onKeyDown(ev: ViewportKeyEvent, ctx: ToolContext): void {
    if (ev.key === 'Escape' && this.draft) {
      this.draft = null;
      ctx.invalidateOverlay();
    }
  }

  override renderOverlay(ctx: ToolContext): ReactNode {
    if (!this.draft) return null;
    const head = worldToScreen(ctx.camera.camera, this.draft.headX, this.draft.headY);
    const tip = worldToScreen(ctx.camera.camera, this.draft.tipX, this.draft.tipY);
    return createElement('g', { key: 'bone-draft' },
      createElement('line', {
        x1: head[0],
        y1: head[1],
        x2: tip[0],
        y2: tip[1],
        stroke: '#ffae00',
        strokeWidth: 2,
        strokeDasharray: '5 3',
      }),
      createElement('circle', { cx: head[0], cy: head[1], r: 4, fill: '#ffae00' }),
      createElement('circle', { cx: tip[0], cy: tip[1], r: 3, fill: '#fff', stroke: '#ffae00', strokeWidth: 1 }),
    );
  }
}

function nextBoneName(ctx: ToolContext): string {
  const bones = ctx.doc.skeleton.bones;
  let n = Object.keys(bones).length + 1;
  while (Object.values(bones).some((b) => b.name === `bone${n}`)) n++;
  return `bone${n}`;
}

/**
 * Pick a collection for a brand-new bone.
 *
 *   1. If chaining off a parent, inherit that bone's collection — the new
 *      bone *must* live in the same data-block to keep skinning consistent.
 *   2. Otherwise look at the current selection — if anything is selected
 *      and we can resolve a collection from it (bone, slot, mesh) use that.
 *   3. Failing both, return null and let the document layer fall back.
 */
function resolveCollectionIdForNewBone(
  ctx: ToolContext,
  parentId: Id | null,
): Id | null {
  if (parentId !== null) {
    const parent = ctx.doc.skeleton.bones[parentId];
    if (parent) return parent.collectionId;
  }
  for (const item of ctx.selection.all()) {
    if (item.kind === 'bone') {
      const b = ctx.doc.skeleton.bones[item.id];
      if (b) return b.collectionId;
    } else if (item.kind === 'slot') {
      const s = ctx.doc.slots[item.id];
      if (s) return s.collectionId;
    } else if (item.kind === 'mesh') {
      const m = ctx.doc.meshes[item.id];
      if (m) return m.collectionId;
    }
  }
  return null;
}
