/**
 * MeshTool — edit the active mesh attachment's vertices.
 *
 * - Click empty area → add vertex.
 * - Click + drag a vertex → move it.
 * - Delete / Backspace on a selected vertex → remove.
 * - Shift+click two vertices → insert an edge between them.
 *
 * The tool is only meaningful when the SelectionStore contains a mesh
 * (kind: 'mesh') or a vertex (kind: 'vertex'). It dispatches
 * `setMeshVertices` for geometry changes.
 */

import { createElement, type ReactNode } from 'react';
import { setMeshVertices, type Id, type SelectionItem } from '@s2d/document';
import { ToolBase, type ToolContext, type ViewportPointerEvent, type ViewportKeyEvent } from './Tool.js';
import { hitTestMeshVertex } from '../hit-test.js';
import { MeshOverlay } from '../gizmos/MeshOverlay.js';
import { worldToScreen } from '../coords.js';

interface DragState {
  meshId: Id;
  vertexIndex: number;
  startVerts: number[];
}

const VERTEX_HIT_PX = 8;

export class MeshTool extends ToolBase {
  readonly id = 'mesh' as const;
  readonly cursor = 'crosshair';

  private drag: DragState | null = null;
  /** Vertex index awaiting an edge partner after shift+click. */
  private pendingEdgeVertex: { meshId: Id; index: number } | null = null;

  override onPointerDown(ev: ViewportPointerEvent, ctx: ToolContext): void {
    const meshId = this.activeMeshId(ctx);
    if (!meshId) return;
    const mesh = ctx.doc.meshes[meshId];
    if (!mesh) return;

    const threshold = VERTEX_HIT_PX / ctx.camera.camera.zoom;
    const hit = hitTestMeshVertex(ctx.doc, meshId, ev.worldX, ev.worldY, threshold);

    if (ev.modifiers.shift && hit) {
      // Edge insertion mode: collect two vertices.
      if (!this.pendingEdgeVertex) {
        this.pendingEdgeVertex = { meshId, index: hit.index };
      } else if (this.pendingEdgeVertex.meshId === meshId && this.pendingEdgeVertex.index !== hit.index) {
        this.insertEdge(ctx, meshId, this.pendingEdgeVertex.index, hit.index);
        this.pendingEdgeVertex = null;
      }
      ctx.invalidateOverlay();
      return;
    }

    if (hit) {
      // Begin moving a vertex.
      this.drag = {
        meshId,
        vertexIndex: hit.index,
        startVerts: mesh.vertices.slice(),
      };
      ctx.selection.selectOne({ kind: 'vertex', id: meshId, subId: hit.index });
      ctx.invalidateOverlay();
      return;
    }

    // Empty area: add new vertex at cursor.
    const next = mesh.vertices.slice();
    const newIdx = next.length / 2;
    next.push(ev.worldX, ev.worldY);
    ctx.document.dispatch(setMeshVertices({ id: meshId, vertices: next }));
    ctx.selection.selectOne({ kind: 'vertex', id: meshId, subId: newIdx });
    ctx.invalidateOverlay();
  }

  override onPointerMove(ev: ViewportPointerEvent, ctx: ToolContext): void {
    if (!this.drag) return;
    const verts = this.drag.startVerts.slice();
    verts[this.drag.vertexIndex * 2] = ev.worldX;
    verts[this.drag.vertexIndex * 2 + 1] = ev.worldY;
    ctx.document.dispatch(setMeshVertices({ id: this.drag.meshId, vertices: verts }));
    ctx.invalidateOverlay();
  }

  override onPointerUp(_ev: ViewportPointerEvent, ctx: ToolContext): void {
    this.drag = null;
    ctx.invalidateOverlay();
  }

  override onKeyDown(ev: ViewportKeyEvent, ctx: ToolContext): void {
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      const sel = ctx.selection.getState().primary;
      if (sel && sel.kind === 'vertex' && typeof sel.subId === 'number') {
        this.removeVertex(ctx, sel.id, sel.subId);
        ctx.selection.clear();
        ctx.invalidateOverlay();
      }
    }
    if (ev.key === 'Escape') {
      this.pendingEdgeVertex = null;
      ctx.invalidateOverlay();
    }
  }

  override renderOverlay(ctx: ToolContext): ReactNode {
    const meshId = this.activeMeshId(ctx);
    if (!meshId) return null;
    const mesh = ctx.doc.meshes[meshId];
    if (!mesh) return null;

    const selectedVerts = new Set<number>();
    for (const item of ctx.selection.all()) {
      if (item.kind === 'vertex' && item.id === meshId && typeof item.subId === 'number') {
        selectedVerts.add(item.subId);
      }
    }
    if (this.pendingEdgeVertex && this.pendingEdgeVertex.meshId === meshId) {
      selectedVerts.add(this.pendingEdgeVertex.index);
    }

    return createElement(MeshOverlay, {
      vertices: mesh.vertices,
      indices: mesh.indices,
      ...(mesh.edges !== undefined ? { edges: mesh.edges } : {}),
      worldToScreen: (wx: number, wy: number) => worldToScreen(ctx.camera.camera, wx, wy),
      selectedVertices: selectedVerts,
      showWireframe: true,
    });
  }

  // ---------------------------------------------------------------------------

  private activeMeshId(ctx: ToolContext): Id | null {
    for (const item of [ctx.selection.getState().primary, ...ctx.selection.all()].filter(Boolean) as SelectionItem[]) {
      if (item.kind === 'mesh') return item.id;
      if (item.kind === 'vertex') return item.id;
    }
    return null;
  }

  private removeVertex(ctx: ToolContext, meshId: Id, vertexIndex: number): void {
    const mesh = ctx.doc.meshes[meshId];
    if (!mesh) return;
    const verts = mesh.vertices.slice();
    verts.splice(vertexIndex * 2, 2);
    ctx.document.dispatch(setMeshVertices({ id: meshId, vertices: verts }));
  }

  private insertEdge(_ctx: ToolContext, _meshId: Id, _a: number, _b: number): void {
    // Edge insertion in the document model is represented via the
    // `edges` outline array on `MeshDoc`. We don't have a dedicated
    // command for outline edits yet — for now we no-op gracefully so
    // tools stay forward-compatible. The mesh edit ops in `@s2d/mesh`
    // operate on a `MeshEditState` snapshot which the inspector takes
    // care of round-tripping. A follow-up will lift `insertEdge` into
    // a top-level command.
  }
}
