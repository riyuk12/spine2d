/**
 * PoseTool — manipulate bones in the current frame (FK).
 *
 * - Click + drag a bone's tip → rotates the bone around its head.
 * - Click + drag a bone's body → translates (parent-relative).
 * - Auto-key mode: every transform mutation also writes a keyframe at the
 *   current playhead time. The actual track/keyframe wiring lives in the
 *   Timeline module; PoseTool dispatches `addKeyframe` once per axis when
 *   `autoKey` is enabled. If no animation is active, auto-key is silently
 *   skipped (still mutates the bone's transform, which functions as a
 *   pose preview).
 */

import { setBoneTransform, type Id, type Transform } from '@s2d/document';
import { ToolBase, type ToolContext, type ViewportPointerEvent } from './Tool.js';
import { computeBoneWorldFrames, distancePointToSegment, type BoneFrame } from '../hit-test.js';
import { autoKey as dispatchAutoKey } from './auto-key.js';
import { logBoneEdit } from './pose-log.js';

const TIP_PICK_PX = 10;
const BODY_PICK_PX = 8;

type Mode = 'rotate' | 'translate';

interface DragState {
  boneId: Id;
  mode: Mode;
  startTransform: Transform;
  startWorldX: number;
  startWorldY: number;
  parentFrame: BoneFrame | null;
}

export class PoseTool extends ToolBase {
  readonly id = 'pose' as const;
  readonly cursor = 'grab';

  autoKey = false;
  private drag: DragState | null = null;

  /** External setter — the K hotkey moved to the editor's global keyframe
   *  insert. Auto-key is now toggled from a transport button in TimelineStub. */
  setAutoKey(b: boolean): void {
    this.autoKey = b;
  }

  override onPointerDown(ev: ViewportPointerEvent, ctx: ToolContext): void {
    if (ev.button !== 0) return;
    const frames = computeBoneWorldFrames(ctx.doc);
    const zoom = ctx.camera.camera.zoom;
    const tipThreshold = TIP_PICK_PX / zoom;
    const bodyThreshold = BODY_PICK_PX / zoom;

    let pickId: Id | null = null;
    let pickMode: Mode | null = null;
    let bestDist = Infinity;
    for (const [id, frame] of frames) {
      const dTip = Math.hypot(frame.tx - ev.worldX, frame.ty - ev.worldY);
      if (dTip < tipThreshold && dTip < bestDist) {
        bestDist = dTip;
        pickId = id;
        pickMode = 'rotate';
        continue;
      }
      const { distance } = distancePointToSegment(ev.worldX, ev.worldY, frame.ox, frame.oy, frame.tx, frame.ty);
      if (distance < bodyThreshold && distance < bestDist) {
        bestDist = distance;
        pickId = id;
        pickMode = 'translate';
      }
    }

    if (!pickId || !pickMode) return;
    const bone = ctx.doc.skeleton.bones[pickId];
    if (!bone) return;
    const parentFrame = bone.parentId ? frames.get(bone.parentId) ?? null : null;
    this.drag = {
      boneId: pickId,
      mode: pickMode,
      startTransform: cloneTransform(bone.bind),
      startWorldX: ev.worldX,
      startWorldY: ev.worldY,
      parentFrame,
    };
    ctx.selection.selectOne({ kind: 'bone', id: pickId });
    ctx.invalidateOverlay();
  }

  override onPointerMove(ev: ViewportPointerEvent, ctx: ToolContext): void {
    if (!this.drag) return;
    const d = this.drag;
    const dx = ev.worldX - d.startWorldX;
    const dy = ev.worldY - d.startWorldY;
    let newPosX = d.startTransform.position[0];
    let newPosY = d.startTransform.position[1];
    let newRot = d.startTransform.rotation;

    if (d.mode === 'translate') {
      let lx = dx;
      let ly = dy;
      if (d.parentFrame) {
        const c = Math.cos(-d.parentFrame.rotation);
        const s = Math.sin(-d.parentFrame.rotation);
        lx = (c * dx - s * dy) / (d.parentFrame.scaleX || 1);
        ly = (s * dx + c * dy) / (d.parentFrame.scaleY || 1);
      }
      newPosX = d.startTransform.position[0] + lx;
      newPosY = d.startTransform.position[1] + ly;
      logBoneEdit(ctx.document, d.boneId, () => {
        ctx.document.dispatch(
          setBoneTransform({ id: d.boneId, bind: { position: [newPosX, newPosY] } }),
        );
      });
    } else {
      const frames = computeBoneWorldFrames(ctx.doc);
      const frame = frames.get(d.boneId);
      if (!frame) return;
      const a0 = Math.atan2(d.startWorldY - frame.oy, d.startWorldX - frame.ox);
      const a1 = Math.atan2(ev.worldY - frame.oy, ev.worldX - frame.ox);
      const drot = a1 - a0;
      newRot = d.startTransform.rotation + drot;
      logBoneEdit(ctx.document, d.boneId, () => {
        ctx.document.dispatch(setBoneTransform({ id: d.boneId, bind: { rotation: newRot } }));
      });
    }

    if (this.autoKey && ctx.activeAnimationId) {
      const animId = ctx.activeAnimationId;
      const t = ctx.playheadTime;
      if (d.mode === 'translate') {
        dispatchAutoKey({
          store: ctx.document,
          animationId: animId,
          playheadTime: t,
          target: { kind: 'bone', boneId: d.boneId, property: 'translateX' },
          value: newPosX,
        });
        dispatchAutoKey({
          store: ctx.document,
          animationId: animId,
          playheadTime: t,
          target: { kind: 'bone', boneId: d.boneId, property: 'translateY' },
          value: newPosY,
        });
      } else {
        dispatchAutoKey({
          store: ctx.document,
          animationId: animId,
          playheadTime: t,
          target: { kind: 'bone', boneId: d.boneId, property: 'rotate' },
          value: newRot,
        });
      }
    }
    ctx.invalidateOverlay();
  }

  override onPointerUp(_ev: ViewportPointerEvent, ctx: ToolContext): void {
    this.drag = null;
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
