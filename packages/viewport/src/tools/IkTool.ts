/**
 * IkTool — editor-only IK preview.
 *
 * Click empty space then click a chain's end-effector bone → creates an
 * (editor-local) IK target. Drag the target → the tool previews the IK pose
 * via `@s2d/skeleton`'s `solveTwoBone` / `solveFabrik` and dispatches FK
 * transform commands to update the bones in the document.
 *
 * Document-level IK constraints (which are baked to FK on export) are
 * tracked separately by the asset pipeline; this tool focuses on
 * authoring-time interactive preview.
 */

import { createElement, type ReactNode } from 'react';
import { setBoneTransform, type Id } from '@s2d/document';
import { logBoneEdit } from './pose-log.js';
import { solveFabrik } from '@s2d/skeleton';
import { ToolBase, type ToolContext, type ViewportPointerEvent } from './Tool.js';
import { computeBoneWorldFrames } from '../hit-test.js';
import { worldToScreen } from '../coords.js';
import {
  applyFabrikSolution,
  buildRuntimeSkeletonFromChain,
} from './ik-fabrik-adapter.js';

interface IkTarget {
  chain: Id[]; // root-first ordered chain
  worldX: number;
  worldY: number;
}

const PICK_PX = 10;

export class IkTool extends ToolBase {
  readonly id = 'ik' as const;
  readonly cursor = 'crosshair';

  private target: IkTarget | null = null;
  private dragging = false;

  override onPointerDown(ev: ViewportPointerEvent, ctx: ToolContext): void {
    if (ev.button !== 0) return;

    if (this.target) {
      // Check whether the cursor is on the target → start dragging.
      const dx = ev.worldX - this.target.worldX;
      const dy = ev.worldY - this.target.worldY;
      if (Math.hypot(dx, dy) <= PICK_PX / ctx.camera.camera.zoom) {
        this.dragging = true;
        return;
      }
    }

    // Otherwise: try to attach a target to the nearest bone tip.
    const frames = computeBoneWorldFrames(ctx.doc);
    let bestId: Id | null = null;
    let bestDist = PICK_PX / ctx.camera.camera.zoom;
    for (const [id, frame] of frames) {
      const d = Math.hypot(frame.tx - ev.worldX, frame.ty - ev.worldY);
      if (d <= bestDist) {
        bestDist = d;
        bestId = id;
      }
    }
    if (!bestId) return;

    const chain = buildChain(ctx.doc.skeleton.bones, bestId, 4);
    const frame = frames.get(bestId)!;
    this.target = { chain, worldX: frame.tx, worldY: frame.ty };
    ctx.invalidateOverlay();
  }

  override onPointerMove(ev: ViewportPointerEvent, ctx: ToolContext): void {
    if (!this.target || !this.dragging) return;
    this.target.worldX = ev.worldX;
    this.target.worldY = ev.worldY;
    this.solveAndApply(ctx);
    ctx.invalidateOverlay();
  }

  override onPointerUp(_ev: ViewportPointerEvent, ctx: ToolContext): void {
    this.dragging = false;
    ctx.invalidateOverlay();
  }

  override renderOverlay(ctx: ToolContext): ReactNode {
    if (!this.target) return null;
    const [sx, sy] = worldToScreen(ctx.camera.camera, this.target.worldX, this.target.worldY);
    return createElement('g', { key: 'ik-target' },
      createElement('circle', {
        cx: sx,
        cy: sy,
        r: 9,
        fill: 'rgba(80, 230, 255, 0.18)',
        stroke: '#3aa0ff',
        strokeWidth: 2,
      }),
      createElement('circle', {
        cx: sx,
        cy: sy,
        r: 2,
        fill: '#3aa0ff',
      }),
    );
  }

  /**
   * Two-bone analytic IK for chains of length 2; CCD-style fallback for
   * longer chains. We dispatch local-rotation setBoneTransform commands
   * for each chain bone — this is a preview, the document still owns
   * the canonical state.
   */
  private solveAndApply(ctx: ToolContext): void {
    if (!this.target) return;
    const chain = this.target.chain;
    if (chain.length === 0) return;

    if (chain.length === 2) {
      this.solveTwoBoneApprox(ctx, chain[0]!, chain[1]!, this.target.worldX, this.target.worldY);
    } else {
      this.solveFabrikViaAdapter(ctx, chain, this.target.worldX, this.target.worldY);
    }
  }

  private solveTwoBoneApprox(ctx: ToolContext, rootId: Id, childId: Id, tx: number, ty: number): void {
    const frames = computeBoneWorldFrames(ctx.doc);
    const root = ctx.doc.skeleton.bones[rootId];
    const child = ctx.doc.skeleton.bones[childId];
    const rootFrame = frames.get(rootId);
    if (!root || !child || !rootFrame) return;
    const a = root.length;
    const b = child.length;
    const dx = tx - rootFrame.ox;
    const dy = ty - rootFrame.oy;
    const dist = Math.max(1e-4, Math.hypot(dx, dy));
    const clamped = Math.min(dist, a + b - 1e-3);
    const cosChild = (a * a + b * b - clamped * clamped) / (2 * a * b);
    const childAngle = Math.PI - Math.acos(Math.max(-1, Math.min(1, cosChild)));
    const cosRoot = (a * a + clamped * clamped - b * b) / (2 * a * clamped);
    const rootInterior = Math.acos(Math.max(-1, Math.min(1, cosRoot)));
    const baseAngle = Math.atan2(dy, dx);
    const rootRot = baseAngle - rootInterior;
    // Local rotations
    logBoneEdit(ctx.document, rootId, () => {
      ctx.document.dispatch(setBoneTransform({ id: rootId, bind: { rotation: rootRot } }));
    });
    logBoneEdit(ctx.document, childId, () => {
      ctx.document.dispatch(setBoneTransform({ id: childId, bind: { rotation: childAngle } }));
    });
  }

  /**
   * FABRIK-based solve for chains of length >= 3.
   *
   * Materialise a runtime `Skeleton` from the document's chain (plus a
   * synthetic anchor that captures the chain root's parent world frame),
   * run `solveFabrik` once — which converges in O(n) per iteration with
   * a small fixed iteration cap — then read the resolved local rotations
   * back and dispatch them as `setBoneTransform` commands in a single
   * synchronous batch.
   *
   * The previous CCD path called `computeBoneWorldFrames(doc)` and
   * dispatched a command inside the inner joint loop, making the cost
   * effectively O(iterations * chain^2) and triggering an undo-stack
   * entry per joint. FABRIK gives us O(iterations * chain) with one
   * gesture-scoped batch of commands.
   */
  private solveFabrikViaAdapter(
    ctx: ToolContext,
    chain: Id[],
    tx: number,
    ty: number,
  ): void {
    const doc = ctx.document.getState();
    const { skeleton, chainIndices } = buildRuntimeSkeletonFromChain(doc, chain);
    if (chainIndices.length === 0) return;
    solveFabrik(skeleton, chainIndices, tx, ty, 8, 1e-3);
    applyFabrikSolution(ctx.document, doc, chain, skeleton);
  }
}

/**
 * Walk up from `endId` collecting bone IDs (root-first ordering).
 */
function buildChain(
  bones: Record<Id, { parentId: Id | null }>,
  endId: Id,
  maxLen: number,
): Id[] {
  const out: Id[] = [];
  let cursor: Id | null = endId;
  while (cursor !== null && out.length < maxLen) {
    out.unshift(cursor);
    const parent: Id | null = bones[cursor]?.parentId ?? null;
    cursor = parent;
  }
  return out;
}
