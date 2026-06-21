import { ProjectState } from '../state/ProjectState.js';
import { SelectionState } from '../state/SelectionState.js';
import { AnimationState } from '../state/AnimationState.js';
import { AnimHelper } from '../core/Animation.js';
import { EventBus } from '../utils/EventBus.js';
import { ComposeRenderer } from '../ui/ComposeRenderer.js';
import { BoneGizmo2D } from '../ui/BoneGizmo2D.js';
import { solve2BoneIK } from '../core/IKSolver.js';
import { Mat3 } from '../math/Mat3.js';

export class AnimateMode {
  constructor(viewport, overlayCtx) {
    this.viewport        = viewport;
    this.ctx             = overlayCtx;
    this.composeRenderer = new ComposeRenderer();
    this.boneGizmo       = new BoneGizmo2D();
    this.activeTool      = 'select';
    this._movingBone     = null;
  }

  activate() {
    // Ensure all regions have composite data
    for (const region of ProjectState.project.regions) {
      ProjectState.initCompositeData(region);
    }

    // Capture rest transforms for animation and skinning
    AnimationState.captureRestTransforms();
    ProjectState.hierarchy.updateAll();
    ProjectState.hierarchy.captureRestPose();
    ProjectState.rebuildAllBuffers();

    // Snapshot rest state for LBS and rigid parenting
    for (const region of ProjectState.project.regions) {
      if (!region.compositeTransform || !region.compositeVertexPositions) continue;

      const t = region.compositeTransform;

      // World-space rest positions (compositeTransform baked in) — used by LBS each frame
      region._lbsRestWorldCVP = region.compositeVertexPositions.map(lp =>
        this.composeRenderer.applyTransform(t, lp)
      );

      // Snapshot of local CVP and compositeTransform so we can restore on deactivate
      region._lbsRestCVP = region.compositeVertexPositions.map(p => ({ x: p.x, y: p.y }));
      region._lbsRestCompositeTransform = { ...t };

      // Rigid parenting rest snapshot
      if (region.parentBoneId) {
        const bone = ProjectState.hierarchy.getBone(region.parentBoneId);
        if (bone) {
          region._restBoneWorld = {
            x: bone.worldOrigin().x,
            y: bone.worldOrigin().y,
            r: bone.worldRotation(),
          };
          region._restCompositeTransform = { ...t };
        }
      }
    }

    this.viewport.activeTool = this;
    EventBus.emit('toolChanged', this.activeTool);
  }

  deactivate() {
    this.viewport.activeTool = null;
    // Restore CVPs and compositeTransforms to pre-animation state
    for (const region of ProjectState.project.regions) {
      if (region._lbsRestCVP) {
        region.compositeVertexPositions = region._lbsRestCVP.map(p => ({ x: p.x, y: p.y }));
      }
      if (region._lbsRestCompositeTransform && region.compositeTransform) {
        Object.assign(region.compositeTransform, region._lbsRestCompositeTransform);
      }
    }
  }

  drawFrame(ctx) {
    // 1. Apply animation keyframes to bone local transforms
    AnimationState.applyToSkeleton();

    // 2. Solve IK chains before world-matrix propagation
    for (const node of ProjectState.hierarchy.nodes.values()) {
      if (node.ikTargetBoneId) solve2BoneIK(ProjectState.hierarchy, node);
    }

    // 3. Propagate world matrices
    ProjectState.hierarchy.updateAll();

    // 4. CPU LBS — update compositeVertexPositions based on bone weights
    this._applyLBS();

    // 5. Rigid parenting fallback (only for regions without weights)
    this._applyRigidParenting();

    // 6. Render assembled character
    this.composeRenderer.render(ctx, this.viewport);
  }

  /** Linear blend skinning — deforms compositeVertexPositions per bone weights. */
  _applyLBS() {
    const skinBindings = ProjectState.project.skin.regionBindings;
    const hierarchy    = ProjectState.hierarchy;

    for (const region of ProjectState.project.regions) {
      if (!region._lbsRestWorldCVP || !region.compositeTransform) continue;

      const bindings = skinBindings[region.id] ?? {};
      const vertices = region.mesh.vertices;
      const cvp      = region.compositeVertexPositions;

      // Check if this region has any bone weights painted
      const hasWeights = Object.keys(bindings).length > 0;
      if (!hasWeights) continue;

      for (let i = 0; i < vertices.length; i++) {
        const v          = vertices[i];
        const restPos    = region._lbsRestWorldCVP[i];
        const influences = bindings[v.id] ?? [];

        if (influences.length === 0) {
          // No weights on this vertex — stays at rest position
          cvp[i] = { x: restPos.x, y: restPos.y };
          continue;
        }

        let sx = 0, sy = 0, totalW = 0;
        for (const { boneId, weight } of influences) {
          const bone = hierarchy.getBone(boneId);
          if (!bone?.inverseRestMatrix) continue;
          const skinMat = Mat3.multiply(bone.worldMatrix, bone.inverseRestMatrix);
          const tp = Mat3.transformPoint(skinMat, restPos.x, restPos.y);
          sx += tp.x * weight;
          sy += tp.y * weight;
          totalW += weight;
        }

        // Blend remaining weight toward rest position (handles sub-unity totals like 50%)
        const rem = Math.max(0, 1.0 - totalW);
        cvp[i] = {
          x: sx + restPos.x * rem,
          y: sy + restPos.y * rem,
        };
      }

      // CVP now holds absolute world positions → make compositeTransform a no-op
      // (applyTransform with identity scale/rotation/dx/dy returns lp unchanged)
      const t = region.compositeTransform;
      t.dx             = 0;
      t.dy             = 0;
      t.rotation       = 0;
      t.scaleX         = 1;
      t.scaleY         = 1;
      t.anchorOffsetX  = 0;
      t.anchorOffsetY  = 0;
    }
  }

  /** Rigid parenting — moves whole region (translation + rotation) with its bone. */
  _applyRigidParenting() {
    const hierarchy    = ProjectState.hierarchy;
    const skinBindings = ProjectState.project.skin.regionBindings;

    for (const region of ProjectState.project.regions) {
      if (!region.parentBoneId || !region._restBoneWorld || !region._restCompositeTransform) continue;

      // Skip regions handled by LBS (they have weights)
      const hasWeights = Object.keys(skinBindings[region.id] ?? {}).length > 0;
      if (hasWeights) continue;

      const bone = hierarchy.getBone(region.parentBoneId);
      if (!bone || !region.compositeTransform) continue;

      const curr = {
        x: bone.worldOrigin().x,
        y: bone.worldOrigin().y,
        r: bone.worldRotation(),
      };
      const rest = region._restBoneWorld;
      const rt   = region._restCompositeTransform;

      region.compositeTransform.dx       = (rt.dx ?? 0) + (curr.x - rest.x);
      region.compositeTransform.dy       = (rt.dy ?? 0) + (curr.y - rest.y);
      region.compositeTransform.rotation = (rt.rotation ?? 0) + (curr.r - rest.r);
    }
  }

  drawOverlay(ctx) {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    // Mesh wireframe — shows deformation in real time
    this._drawMeshWireframe(ctx);

    // Bone skeleton on top
    this.boneGizmo.draw(ctx, ProjectState.hierarchy, this.viewport, SelectionState.boneId);
  }

  /** Draw triangle edges over each region so the user can see mesh deformation. */
  _drawMeshWireframe(ctx) {
    const z = this.viewport.zoom;
    ctx.save();
    this.viewport.setTransformCtx(ctx);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth   = 0.8 / z;

    for (const region of ProjectState.project.regions) {
      if (!region.compositeTransform || !region.compositeVertexPositions) continue;
      const t   = region.compositeTransform;
      const cvp = region.compositeVertexPositions;
      const { indices } = region.mesh;
      if (!indices.length) continue;

      for (let i = 0; i < indices.length; i += 3) {
        const i0 = indices[i], i1 = indices[i + 1], i2 = indices[i + 2];
        const cp0 = cvp[i0], cp1 = cvp[i1], cp2 = cvp[i2];
        if (!cp0 || !cp1 || !cp2) continue;
        const d0 = this.composeRenderer.applyTransform(t, cp0);
        const d1 = this.composeRenderer.applyTransform(t, cp1);
        const d2 = this.composeRenderer.applyTransform(t, cp2);
        ctx.beginPath();
        ctx.moveTo(d0.x, d0.y); ctx.lineTo(d1.x, d1.y);
        ctx.lineTo(d2.x, d2.y); ctx.closePath();
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  setTool(name) {
    this.activeTool = name;
    EventBus.emit('toolChanged', name);
  }

  onMouseDown(worldPos, e) {
    const node = ProjectState.hierarchy.boneAtPoint(worldPos.x, worldPos.y, this.viewport.zoom);
    if (node) {
      SelectionState.selectBone(node.id);
      this._movingBone = node;
    } else {
      SelectionState.selectBone(null);
      this._movingBone = null;
    }
  }

  onMouseMove(worldPos, e) {
    if (!this._movingBone) return;
    const origin = this._movingBone.worldOrigin();
    const angle  = Math.atan2(worldPos.x - origin.x, -(worldPos.y - origin.y));
    ProjectState.updateBoneTransform(this._movingBone.id, { rotation: angle });
    ProjectState.hierarchy.updateAll();
    EventBus.emit('inspector:refresh');
  }

  onMouseUp(worldPos, e) {
    this._movingBone = null;
  }

  onDblClick() {}

  /** Record keyframes for the selected bone at the current playhead time. */
  recordKeyframe() {
    const anim = AnimationState.activeAnimation;
    if (!anim) return;
    const boneId = SelectionState.boneId;
    if (!boneId) return;
    const node = ProjectState.hierarchy.getBone(boneId);
    if (!node) return;
    const t  = AnimationState.currentTime;
    const lt = node.localTransform;
    for (const prop of ['x', 'y', 'rotation', 'scaleX', 'scaleY']) {
      const track = AnimHelper.getOrCreateTrack(anim, boneId, prop);
      AnimHelper.setKeyframe(track, t, lt[prop]);
    }
    EventBus.emit('timeline:refresh');
  }

  get toolButtons() {
    return [
      { id: 'select', label: '↖ Select/Rotate' },
    ];
  }
}
