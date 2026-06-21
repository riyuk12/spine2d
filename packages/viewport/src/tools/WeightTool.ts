/**
 * WeightTool — paint per-bone vertex weights on the active mesh.
 *
 * - Drag pointer over mesh vertices → paints the current bone's weight at
 *   each vertex inside the brush radius. The amount applied is shaped by
 *   the brush's falloff (smooth Hermite).
 * - `[` / `]` adjust radius.
 * - `X` toggles between add and subtract.
 * - `B` + drag resizes the brush directly.
 * - Selected bone (from SelectionStore) drives which channel gets painted.
 *
 * The mesh's vertex weight set is normalised after every brush stroke so
 * the four influences sum to 1 per vertex.
 */

import { createElement, type ReactNode } from 'react';
import { setMeshWeights, type Id, type SelectionItem, type VertexWeights } from '@s2d/document';
import { ToolBase, type ToolContext, type ViewportPointerEvent, type ViewportKeyEvent } from './Tool.js';
import { worldToScreen } from '../coords.js';
import { MeshOverlay } from '../gizmos/MeshOverlay.js';

const MAX_INFLUENCES_PER_VERTEX = 4;

interface BrushState {
  active: boolean;
  /** Sizing-via-B+drag in progress? */
  resizing: boolean;
  resizeStartPx: number;
  resizeStartRadius: number;
  /** Last cursor world position so we can interpolate. */
  lastWorldX: number;
  lastWorldY: number;
}

export class WeightTool extends ToolBase {
  readonly id = 'weight' as const;
  readonly cursor = 'none';

  radius = 32; // world units
  strength = 0.4;
  mode: 'add' | 'subtract' = 'add';
  cursorWorldX = 0;
  cursorWorldY = 0;

  private brush: BrushState = {
    active: false,
    resizing: false,
    resizeStartPx: 0,
    resizeStartRadius: 0,
    lastWorldX: 0,
    lastWorldY: 0,
  };

  override onPointerDown(ev: ViewportPointerEvent, ctx: ToolContext): void {
    if (ev.button !== 0) return;
    this.brush.active = true;
    this.brush.lastWorldX = ev.worldX;
    this.brush.lastWorldY = ev.worldY;
    this.paint(ev, ctx);
  }

  override onPointerMove(ev: ViewportPointerEvent, ctx: ToolContext): void {
    this.cursorWorldX = ev.worldX;
    this.cursorWorldY = ev.worldY;
    if (this.brush.resizing) {
      const dx = ev.screenX - this.brush.resizeStartPx;
      this.radius = Math.max(2, this.brush.resizeStartRadius + dx / ctx.camera.camera.zoom);
      ctx.invalidateOverlay();
      return;
    }
    if (this.brush.active) {
      this.paint(ev, ctx);
    }
    ctx.invalidateOverlay();
  }

  override onPointerUp(_ev: ViewportPointerEvent, ctx: ToolContext): void {
    this.brush.active = false;
    ctx.invalidateOverlay();
  }

  override onKeyDown(ev: ViewportKeyEvent, ctx: ToolContext): void {
    if (ev.key === '[') this.radius = Math.max(1, this.radius * 0.85);
    else if (ev.key === ']') this.radius = this.radius * 1.18;
    else if (ev.key === 'x' || ev.key === 'X') this.mode = this.mode === 'add' ? 'subtract' : 'add';
    else if (ev.key === 'b' || ev.key === 'B') {
      this.brush.resizing = true;
      this.brush.resizeStartPx = 0;
      this.brush.resizeStartRadius = this.radius;
    }
    ctx.invalidateOverlay();
  }

  override onKeyUp(ev: ViewportKeyEvent, ctx: ToolContext): void {
    if (ev.key === 'b' || ev.key === 'B') {
      this.brush.resizing = false;
    }
    ctx.invalidateOverlay();
  }

  override renderOverlay(ctx: ToolContext): ReactNode {
    const meshId = this.activeMeshId(ctx);
    const cursor = worldToScreen(ctx.camera.camera, this.cursorWorldX, this.cursorWorldY);
    const radiusPx = this.radius * ctx.camera.camera.zoom;
    const overlay: ReactNode[] = [];

    if (meshId) {
      const mesh = ctx.doc.meshes[meshId];
      if (mesh) {
        const boneId = this.activeBoneId(ctx);
        const heat = boneId ? buildHeatmap(mesh.weights, boneId) : undefined;
        overlay.push(
          createElement(MeshOverlay, {
            key: 'mesh',
            vertices: mesh.vertices,
            indices: mesh.indices,
            ...(mesh.edges !== undefined ? { edges: mesh.edges } : {}),
            worldToScreen: (wx: number, wy: number) => worldToScreen(ctx.camera.camera, wx, wy),
            ...(heat !== undefined ? { heatmap: heat } : {}),
            showWireframe: true,
          }),
        );
      }
    }

    overlay.push(
      createElement('circle', {
        key: 'brush',
        cx: cursor[0],
        cy: cursor[1],
        r: radiusPx,
        fill: 'none',
        stroke: this.mode === 'add' ? '#5cd35c' : '#ff5a5a',
        strokeWidth: 1.5,
        strokeDasharray: '4 4',
        pointerEvents: 'none',
      }),
    );
    return overlay;
  }

  // ---------------------------------------------------------------------------

  private activeMeshId(ctx: ToolContext): Id | null {
    for (const item of [ctx.selection.getState().primary, ...ctx.selection.all()].filter(Boolean) as SelectionItem[]) {
      if (item.kind === 'mesh') return item.id;
      if (item.kind === 'vertex') return item.id;
    }
    return null;
  }

  private activeBoneId(ctx: ToolContext): Id | null {
    for (const item of [ctx.selection.getState().primary, ...ctx.selection.all()].filter(Boolean) as SelectionItem[]) {
      if (item.kind === 'bone') return item.id;
    }
    return null;
  }

  private paint(ev: ViewportPointerEvent, ctx: ToolContext): void {
    const meshId = this.activeMeshId(ctx);
    if (!meshId) return;
    const boneId = this.activeBoneId(ctx);
    if (!boneId) return;
    const mesh = ctx.doc.meshes[meshId];
    if (!mesh) return;

    const vertCount = mesh.vertices.length / 2;
    const weights: VertexWeights[] = mesh.weights.length === vertCount
      ? mesh.weights.map(cloneWeights)
      : Array.from({ length: vertCount }, () => ({ boneIds: [], weights: [] }));

    const r2 = this.radius * this.radius;
    const sign = this.mode === 'add' ? 1 : -1;
    let changed = false;

    for (let i = 0; i < vertCount; i++) {
      const vx = mesh.vertices[i * 2]!;
      const vy = mesh.vertices[i * 2 + 1]!;
      const d2 = (vx - ev.worldX) ** 2 + (vy - ev.worldY) ** 2;
      if (d2 > r2) continue;
      const t = 1 - Math.sqrt(d2) / this.radius;
      const falloff = t * t * (3 - 2 * t); // smoothstep
      const delta = sign * this.strength * falloff;
      const w = weights[i]!;
      const slot = w.boneIds.indexOf(boneId);
      if (slot === -1) {
        if (delta <= 0) continue;
        w.boneIds.push(boneId);
        w.weights.push(0);
      }
      const idx = slot === -1 ? w.boneIds.length - 1 : slot;
      w.weights[idx] = Math.max(0, Math.min(1, w.weights[idx]! + delta));
      normalizeWeights(w);
      changed = true;
    }

    if (changed) {
      ctx.document.dispatch(setMeshWeights({ id: meshId, weights }));
    }
  }
}

function cloneWeights(w: VertexWeights): VertexWeights {
  return { boneIds: w.boneIds.slice(), weights: w.weights.slice() };
}

/**
 * Cap influences to 4 and renormalise to sum to 1.
 * Drops the smallest weight if we're over the cap.
 */
function normalizeWeights(w: VertexWeights): void {
  while (w.boneIds.length > MAX_INFLUENCES_PER_VERTEX) {
    let minIdx = 0;
    for (let i = 1; i < w.weights.length; i++) {
      if (w.weights[i]! < w.weights[minIdx]!) minIdx = i;
    }
    w.boneIds.splice(minIdx, 1);
    w.weights.splice(minIdx, 1);
  }
  let sum = 0;
  for (const v of w.weights) sum += v;
  if (sum <= 1e-6) return;
  for (let i = 0; i < w.weights.length; i++) w.weights[i] = w.weights[i]! / sum;
}

function buildHeatmap(weights: VertexWeights[], boneId: Id): number[] {
  const out: number[] = new Array(weights.length).fill(0);
  for (let i = 0; i < weights.length; i++) {
    const w = weights[i]!;
    const idx = w.boneIds.indexOf(boneId);
    if (idx !== -1) out[i] = w.weights[idx] ?? 0;
  }
  return out;
}
