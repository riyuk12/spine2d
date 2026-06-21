/**
 * Mounts the real @s2d/viewport (WebGPU canvas + tool dispatch) and drives
 * it with a real `buildScene` callback that produces DrawCommands for the
 * @s2d/renderer.
 *
 * Previously the editor compensated for an empty buildScene by stacking a
 * DOM `<img>` overlay and a Canvas-2D mesh renderer on top of the canvas.
 * Those layers are gone — everything renders through the WebGPU pipeline.
 *
 * Pan/zoom is owned by the Viewport's `CameraController`. We mirror it into
 * a module-level singleton so non-React code (asset-import auto-fit) can
 * drive it without prop-drilling.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUIStore } from '@s2d/editor-ui';
import {
  Viewport,
  createDefaultRegistry,
  KnifeTool,
  type BuildSceneArgs as ViewportBuildSceneArgs,
  type CameraController,
  type ToolRegistry,
} from '@s2d/viewport';
import type { Renderer, Scene } from '@s2d/renderer';
import { useAdapter } from './adapters/DocumentContext';
import { buildSceneFromDocument, setActiveRenderer } from './render/sceneBuilder';
import { getPlayhead } from './playback/playheadStore';
import { registerCameraSetter } from './render/cameraSingleton';
import { makeDropHandlers } from './adapters/assetAdapter';
import { commitPolygon } from './render/cutoutCommit';
import { getCutoutMode } from './cutoutMode';
import { setActiveCollectionId } from './adapters/activeCollection';

export function ViewportStub(): JSX.Element {
  const { store, selection } = useAdapter();
  const setTelemetry = useUIStore((s) => s.setTelemetry);
  const cameraCtrlRef = useRef<CameraController | null>(null);
  // Visual feedback while the user is dragging an image over the viewport.
  const [isDragOver, setIsDragOver] = useState(false);

  // Build a custom tool registry with KnifeTool's `onClose` pre-wired to
  // commit a polygon → new collection. We construct it once per ViewportStub
  // mount; the `store` ref is stable so the closure stays valid for the
  // session.
  const toolRegistry = useMemo<ToolRegistry>(() => {
    const reg = createDefaultRegistry();
    const knife = reg.knife as KnifeTool;
    knife.onClose = (outline: number[]) => {
      const mode = getCutoutMode();
      if (!mode.active || !mode.assetId) return;
      const doc = store.getState();
      const asset = doc.assets[mode.assetId];
      if (!asset) return;
      const result = commitPolygon({
        store,
        doc,
        assetId: mode.assetId,
        assetW: asset.width ?? 0,
        assetH: asset.height ?? 0,
        outline,
      });
      if (result) {
        // Make the new cutout the active collection AND select its bone.
        // Two downstream consumers benefit:
        //   • the Inspector / Timeline scope to the cutout the user just
        //     made, instead of staying on whatever was active before
        //   • BoneTool's parent resolver inspects the bone selection —
        //     selecting the cutout's bone means the user's next bone
        //     stroke chains off it and lands in the cutout's collection,
        //     not the default fallback. Without this, freshly-drawn bones
        //     would default to "first collection" (Default).
        setActiveCollectionId(result.collectionId);
        selection.selectOne({ kind: 'bone', id: result.boneId });
      }
    };
    return reg;
  }, [store]);

  // FPS telemetry.
  useEffect(() => {
    let raf = 0;
    let prev = performance.now();
    let frames = 0;
    let acc = 0;
    const tick = (now: number) => {
      const dt = now - prev;
      prev = now;
      acc += dt;
      frames++;
      if (acc >= 500) {
        setTelemetry({ fps: (frames * 1000) / acc, drawCalls: 0, vertexCount: 0 });
        frames = 0;
        acc = 0;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [setTelemetry]);

  // Wire the camera singleton to the Viewport's CameraController so external
  // callers (asset-import auto-fit) can set the camera state.
  const onCameraReady = useCallback((cc: CameraController) => {
    cameraCtrlRef.current = cc;
  }, []);

  // Register the singleton setter once the camera is available.
  useEffect(() => {
    const unregister = registerCameraSetter((next) => {
      const cc = cameraCtrlRef.current;
      if (!cc) return;
      cc.camera.x = next.x;
      cc.camera.y = next.y;
      cc.camera.zoom = next.zoom;
      cc.camera.markDirty();
    });
    return unregister;
  }, []);

  // Hand the renderer to the scene builder once it's ready.
  const onRendererReady = useCallback((r: Renderer) => {
    setActiveRenderer(r);
  }, []);

  useEffect(() => {
    return () => {
      setActiveRenderer(null);
    };
  }, []);

  // buildScene — feed the document through the scene builder. Use the
  // Viewport's own viewProj (so the gizmo SVG overlay stays in sync).
  const buildScene = useCallback((args: ViewportBuildSceneArgs): Scene => {
    return buildSceneFromDocument(args.doc, {
      viewProj: args.viewProj,
      viewportWidth: args.viewportWidth,
      viewportHeight: args.viewportHeight,
      time: getPlayhead(),
    });
  }, []);

  // Drop-an-image-to-import. `makeDropHandlers` reads any options stashed by
  // the New Project "Image Deformer" preset (`setNextImportMeshOptions`), so
  // the viewport doesn't need to know about presets — it just accepts files.
  const baseDropHandlers = useMemo(
    () => makeDropHandlers(() => setIsDragOver(false)),
    [],
  );
  const dropHandlers = useMemo(
    () => ({
      onDragOver: (e: React.DragEvent) => {
        baseDropHandlers.onDragOver(e);
        if (Array.from(e.dataTransfer.types).includes('Files')) {
          setIsDragOver(true);
        }
      },
      onDragLeave: (e: React.DragEvent) => {
        // Only clear when the drag actually leaves the wrapper, not when
        // moving onto a child element.
        if (e.currentTarget === e.target) setIsDragOver(false);
      },
      onDrop: async (e: React.DragEvent) => {
        setIsDragOver(false);
        await baseDropHandlers.onDrop(e);
      },
    }),
    [baseDropHandlers],
  );

  return (
    <div
      onDragOver={dropHandlers.onDragOver}
      onDragLeave={dropHandlers.onDragLeave}
      onDrop={dropHandlers.onDrop}
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        // Subtle ring while a file is being dragged over the viewport — gives
        // the user a hit target signal without obscuring the canvas content.
        boxShadow: isDragOver
          ? 'inset 0 0 0 2px var(--s2d-accent, #4f8cff)'
          : 'none',
        transition: 'box-shadow 80ms linear',
      }}
    >
      <Viewport
        document={store}
        selection={selection}
        buildScene={buildScene}
        onRendererReady={onRendererReady}
        onCameraReady={onCameraReady}
        toolRegistry={toolRegistry}
        clearColor={[0.047, 0.051, 0.063, 1.0]}
        style={{
          width: '100%',
          height: '100%',
          position: 'relative',
        }}
      />
    </div>
  );
}
