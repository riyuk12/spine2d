/**
 * Viewport — React component that hosts the WebGPU canvas and the SVG
 * overlay layer.
 *
 *   <canvas>     — owned by `@s2d/renderer`'s `Renderer`. Renders the scene
 *                  every rAF tick.
 *   <svg overlay> — owned by the active Tool. Renders gizmos / handles.
 *
 * The component is intentionally agnostic about how the scene is built —
 * it takes a `buildScene` callback that turns the current `Document` plus
 * camera matrix into a `Scene` object the renderer can draw. This keeps
 * the viewport package free of asset-pipeline dependencies.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type WheelEvent as ReactWheelEvent,
} from 'react';
import { Renderer } from '@s2d/renderer';
import type { Scene } from '@s2d/renderer';
import type {
  Document,
  DocumentStore,
  SelectionStore,
  Id,
} from '@s2d/document';
import { useUIStore, type ToolId as UiToolId } from '@s2d/editor-ui';
import { CameraController } from './camera-controller.js';
import { screenToWorld, worldToScreen } from './coords.js';
import {
  ToolManagerProvider,
  createDefaultRegistry,
  type ToolRegistry,
} from './ToolManager.js';
import { computeBoneWorldFrames } from './hit-test.js';
import { BoneOverlay } from './gizmos/BoneOverlay.js';
import type {
  ModifierKeys,
  Tool,
  ToolContext,
  ViewportKeyEvent,
  ViewportPointerEvent,
  ViewportWheelEvent,
} from './tools/Tool.js';

export interface BuildSceneArgs {
  doc: Document;
  /** Column-major view-projection matrix from the camera. */
  viewProj: Float32Array;
  viewportWidth: number;
  viewportHeight: number;
  /** Animation playhead time (seconds). */
  time: number;
}

export interface ViewportProps {
  document: DocumentStore;
  selection: SelectionStore;
  /**
   * Build a `Scene` for the renderer. Called on every doc change (debounced)
   * and on rAF before draw. Implementations are expected to be allocation-
   * free in the steady state.
   */
  buildScene: (args: BuildSceneArgs) => Scene;
  /** Current animation id and playhead time. */
  activeAnimationId?: Id | null;
  playheadTime?: number;
  /** Optional pre-built tool registry, e.g. for tests. */
  toolRegistry?: ToolRegistry;
  /** Optional rendering options forwarded to `@s2d/renderer`. */
  rendererOptions?: { forceBackend?: 'webgpu' | 'webgl2'; dpr?: number };
  /** Forced canvas background. Defaults to a dark editor neutral. */
  clearColor?: readonly [number, number, number, number];
  className?: string;
  style?: CSSProperties;
  /** Notify when the renderer has finished initialising. */
  onRendererReady?: (renderer: Renderer) => void;
  /** Notify when the internal CameraController is ready (called once). */
  onCameraReady?: (camera: CameraController) => void;
  /** Debounce window for scene rebuilds, ms. 0 disables. */
  rebuildDebounceMs?: number;
}

const DEFAULT_CLEAR: readonly [number, number, number, number] = [0.08, 0.08, 0.10, 1];

export function Viewport(props: ViewportProps): ReactNode {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<SVGSVGElement | null>(null);
  const rendererRef = useRef<Renderer | null>(null);
  const cameraCtrlRef = useRef<CameraController | null>(null);
  const registryRef = useRef<ToolRegistry | null>(null);

  // Modifier-key tracking (window-level so it works in onPointerEnter etc.).
  const modifiersRef = useRef<ModifierKeys>({ shift: false, alt: false, meta: false, ctrl: false });

  // Tool context — handed to Tool callbacks. We hold a live reference so
  // the ToolManager can call `activate`/`deactivate` without re-rendering.
  const toolCtxRef = useRef<ToolContext | null>(null);

  // Latest size snapshot, in CSS pixels.
  const [size, setSize] = useState({ width: 1, height: 1, dpr: 1 });
  /** Bump to force overlay re-render. */
  const [overlayTick, setOverlayTick] = useState(0);

  const invalidateOverlay = useCallback(() => setOverlayTick((t) => (t + 1) | 0), []);

  if (!cameraCtrlRef.current) cameraCtrlRef.current = new CameraController();
  if (!registryRef.current) registryRef.current = props.toolRegistry ?? createDefaultRegistry();

  // Notify host of CameraController once it's available.
  const cameraReadyNotifiedRef = useRef(false);
  useEffect(() => {
    if (cameraReadyNotifiedRef.current) return;
    if (!cameraCtrlRef.current) return;
    cameraReadyNotifiedRef.current = true;
    props.onCameraReady?.(cameraCtrlRef.current);
  }, [props.onCameraReady]);

  // ---------------------------------------------------------------------
  // Renderer lifecycle.
  // ---------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new Renderer(props.rendererOptions ?? {});
    rendererRef.current = renderer;
    renderer
      .init(canvas)
      .then(() => {
        if (cancelled) {
          renderer.destroy();
          return;
        }
        props.onRendererReady?.(renderer);
      })
      .catch((err) => {
        // eslint-disable-next-line no-console
        console.error('[Viewport] renderer init failed:', err);
      });
    return () => {
      cancelled = true;
      renderer.destroy();
      rendererRef.current = null;
    };
    // We only init the renderer once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------------
  // ResizeObserver → canvas size, camera viewport.
  // ---------------------------------------------------------------------
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const apply = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      setSize({ width: w, height: h, dpr });
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      cameraCtrlRef.current?.setViewport(w, h);
      rendererRef.current?.resize(w, h, dpr);
    };
    apply();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ---------------------------------------------------------------------
  // Document / selection subscriptions — debounced overlay refresh.
  // ---------------------------------------------------------------------
  const docVersionRef = useRef(0);
  useEffect(() => {
    const debounceMs = props.rebuildDebounceMs ?? 0;
    let pending: ReturnType<typeof setTimeout> | null = null;
    const notify = () => {
      docVersionRef.current = (docVersionRef.current + 1) | 0;
      invalidateOverlay();
    };
    const schedule = () => {
      if (debounceMs <= 0) return notify();
      if (pending) clearTimeout(pending);
      pending = setTimeout(notify, debounceMs);
    };
    const unsub1 = props.document.subscribe(() => schedule());
    const unsub2 = props.selection.subscribe(() => invalidateOverlay());
    return () => {
      unsub1();
      unsub2();
      if (pending) clearTimeout(pending);
    };
  }, [props.document, props.selection, props.rebuildDebounceMs, invalidateOverlay]);

  // ---------------------------------------------------------------------
  // requestAnimationFrame loop — drives both the renderer and overlay.
  // ---------------------------------------------------------------------
  const buildSceneRef = useRef(props.buildScene);
  buildSceneRef.current = props.buildScene;
  const playheadRef = useRef(props.playheadTime ?? 0);
  playheadRef.current = props.playheadTime ?? 0;
  const animIdRef = useRef<Id | null>(props.activeAnimationId ?? null);
  animIdRef.current = props.activeAnimationId ?? null;

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const renderer = rendererRef.current;
      const cam = cameraCtrlRef.current!.camera;
      if (renderer && renderer.backend) {
        const viewProj = cam.update();
        const doc = props.document.getState();
        const scene = buildSceneRef.current({
          doc,
          viewProj,
          viewportWidth: cam.viewportWidth,
          viewportHeight: cam.viewportHeight,
          time: playheadRef.current,
        });
        renderer.drawScene(scene, playheadRef.current);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [props.document]);

  // ---------------------------------------------------------------------
  // Tool context (re-derived each render). Stored in a ref so external
  // subscribers (ToolManager) see the latest.
  // ---------------------------------------------------------------------
  const doc = props.document.getState();
  const toolCtx: ToolContext = useMemo(() => ({
    document: props.document,
    selection: props.selection,
    camera: cameraCtrlRef.current!,
    viewport: { width: size.width, height: size.height, dpr: size.dpr },
    modifiers: modifiersRef.current,
    doc,
    playheadTime: props.playheadTime ?? 0,
    activeAnimationId: props.activeAnimationId ?? null,
    invalidateOverlay,
  }), [doc, props.document, props.selection, props.playheadTime, props.activeAnimationId, size.width, size.height, size.dpr, invalidateOverlay]);
  toolCtxRef.current = toolCtx;

  const activeToolId = useUIStore((s) => s.activeTool);
  const activeTool: Tool = registryRef.current![activeToolId as UiToolId];

  // ---------------------------------------------------------------------
  // Pointer / wheel / key handlers.
  // ---------------------------------------------------------------------
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);

  const toViewportPointer = useCallback(
    (ev: ReactPointerEvent<HTMLDivElement>): ViewportPointerEvent => {
      const rect = (containerRef.current as HTMLDivElement).getBoundingClientRect();
      const sx = ev.clientX - rect.left;
      const sy = ev.clientY - rect.top;
      const last = lastPointerRef.current;
      const dx = last ? sx - last.x : 0;
      const dy = last ? sy - last.y : 0;
      const [wx, wy] = screenToWorld(cameraCtrlRef.current!.camera, sx, sy);
      return {
        pointerId: ev.pointerId,
        screenX: sx,
        screenY: sy,
        worldX: wx,
        worldY: wy,
        pointerType: (ev.pointerType as 'mouse' | 'pen' | 'touch') ?? 'mouse',
        buttons: ev.buttons,
        button: ev.button,
        modifiers: {
          shift: ev.shiftKey,
          alt: ev.altKey,
          meta: ev.metaKey,
          ctrl: ev.ctrlKey,
        },
        deltaX: dx,
        deltaY: dy,
        pressure: ev.pressure ?? 0,
      };
    },
    [],
  );

  const onPointerDown = useCallback((ev: ReactPointerEvent<HTMLDivElement>) => {
    (ev.currentTarget as HTMLDivElement).setPointerCapture(ev.pointerId);
    const vev = toViewportPointer(ev);
    lastPointerRef.current = { x: vev.screenX, y: vev.screenY };
    // Space-held → pan regardless of active tool.
    if (cameraCtrlRef.current!.spaceHeld || ev.button === 1) {
      registryRef.current!.pan.onPointerDown(vev, toolCtxRef.current!);
      return;
    }
    activeTool.onPointerDown(vev, toolCtxRef.current!);
  }, [activeTool, toViewportPointer]);

  const onPointerMove = useCallback((ev: ReactPointerEvent<HTMLDivElement>) => {
    const vev = toViewportPointer(ev);
    lastPointerRef.current = { x: vev.screenX, y: vev.screenY };
    useUIStore.getState().setTelemetry({ cursorX: vev.worldX, cursorY: vev.worldY });
    if (cameraCtrlRef.current!.spaceHeld || (ev.buttons & 4)) {
      registryRef.current!.pan.onPointerMove(vev, toolCtxRef.current!);
      return;
    }
    activeTool.onPointerMove(vev, toolCtxRef.current!);
  }, [activeTool, toViewportPointer]);

  const onPointerUp = useCallback((ev: ReactPointerEvent<HTMLDivElement>) => {
    (ev.currentTarget as HTMLDivElement).releasePointerCapture(ev.pointerId);
    const vev = toViewportPointer(ev);
    if (cameraCtrlRef.current!.spaceHeld) {
      registryRef.current!.pan.onPointerUp(vev, toolCtxRef.current!);
      return;
    }
    activeTool.onPointerUp(vev, toolCtxRef.current!);
  }, [activeTool, toViewportPointer]);

  // Native wheel handler — React's synthetic wheel listener is registered
  // passively on the root, so `preventDefault()` in a React onWheel emits
  // "Unable to preventDefault inside passive event listener" warnings on
  // every scroll. We attach the listener directly to the container with
  // `{ passive: false }` instead, see the useEffect below. The empty React
  // `onWheel` is left only so React doesn't strip the container's
  // pointer-events listeners during reconciliation.
  const onWheel = useCallback((_ev: ReactWheelEvent<HTMLDivElement>) => {
    /* no-op: real handling lives in the native wheel listener */
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handler = (ev: WheelEvent) => {
      ev.preventDefault();
      const rect = el.getBoundingClientRect();
      const sx = ev.clientX - rect.left;
      const sy = ev.clientY - rect.top;
      cameraCtrlRef.current!.handleWheel({
        deltaX: ev.deltaX,
        deltaY: ev.deltaY,
        ctrlKey: ev.ctrlKey,
        metaKey: ev.metaKey,
        cursorX: sx,
        cursorY: sy,
      });
      const [wx, wy] = screenToWorld(cameraCtrlRef.current!.camera, sx, sy);
      const vev: ViewportWheelEvent = {
        screenX: sx,
        screenY: sy,
        worldX: wx,
        worldY: wy,
        deltaX: ev.deltaX,
        deltaY: ev.deltaY,
        modifiers: {
          shift: ev.shiftKey,
          alt: ev.altKey,
          meta: ev.metaKey,
          ctrl: ev.ctrlKey,
        },
        pinch: ev.ctrlKey,
      };
      // toolCtxRef and activeTool may not be ready on the very first frame.
      const ctx = toolCtxRef.current;
      const reg = registryRef.current;
      const tool = reg ? reg[useUIStore.getState().activeTool as UiToolId] : null;
      if (tool && ctx) tool.onWheel(vev, ctx);
      useUIStore.getState().setTelemetry({ zoom: cameraCtrlRef.current!.camera.zoom });
      invalidateOverlay();
    };
    el.addEventListener('wheel', handler, { passive: false });
    return () => el.removeEventListener('wheel', handler);
  }, [invalidateOverlay]);

  // Keyboard at the window level. Tools should be able to receive G/R/S
  // regardless of where focus is, but we still respect text inputs.
  useEffect(() => {
    const isEditable = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const t = el.tagName;
      return t === 'INPUT' || t === 'TEXTAREA' || el.isContentEditable;
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      modifiersRef.current = {
        shift: ev.shiftKey,
        alt: ev.altKey,
        meta: ev.metaKey,
        ctrl: ev.ctrlKey,
      };
      if (isEditable(ev.target)) return;
      // Camera shortcuts get first dibs.
      if (cameraCtrlRef.current!.handleKeyDown({
        key: ev.key,
        code: ev.code,
        metaKey: ev.metaKey,
        ctrlKey: ev.ctrlKey,
        shiftKey: ev.shiftKey,
        altKey: ev.altKey,
      })) {
        invalidateOverlay();
        return;
      }
      const vev: ViewportKeyEvent = {
        key: ev.key,
        code: ev.code,
        modifiers: { ...modifiersRef.current },
        repeat: ev.repeat,
      };
      activeTool.onKeyDown(vev, toolCtxRef.current!);
      invalidateOverlay();
    };
    const onKeyUp = (ev: KeyboardEvent) => {
      modifiersRef.current = {
        shift: ev.shiftKey,
        alt: ev.altKey,
        meta: ev.metaKey,
        ctrl: ev.ctrlKey,
      };
      if (cameraCtrlRef.current!.handleKeyUp({ code: ev.code })) {
        invalidateOverlay();
        return;
      }
      activeTool.onKeyUp?.({
        key: ev.key,
        code: ev.code,
        modifiers: { ...modifiersRef.current },
        repeat: ev.repeat,
      }, toolCtxRef.current!);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [activeTool, invalidateOverlay]);

  // ---------------------------------------------------------------------
  // Render.
  // ---------------------------------------------------------------------
  const overlayContent = useMemo(() => {
    void overlayTick; // re-render dependency
    const ctx = toolCtxRef.current;
    if (!ctx) return null;
    const frames = computeBoneWorldFrames(ctx.doc);
    const sel = ctx.selection.getState();
    const selectedIds = new Set<Id>();
    for (const item of [sel.primary, ...sel.secondary].filter(Boolean) as Array<{ kind: string; id: Id }>) {
      if (item.kind === 'bone') selectedIds.add(item.id);
    }
    return (
      <>
        <BoneOverlay
          frames={frames}
          worldToScreen={(wx, wy) => worldToScreen(ctx.camera.camera, wx, wy)}
          primaryId={sel.primary?.kind === 'bone' ? sel.primary.id : null}
          selectedIds={selectedIds}
        />
        {activeTool.renderOverlay(ctx)}
      </>
    );
  }, [activeTool, overlayTick]);

  return (
    <ToolManagerProvider contextRef={toolCtxRef} registry={registryRef.current!}>
      <div
        ref={containerRef}
        className={props.className}
        style={{
          position: 'relative',
          overflow: 'hidden',
          width: '100%',
          height: '100%',
          touchAction: 'none',
          cursor: activeTool.cursor,
          ...(props.style ?? {}),
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
      >
        <canvas
          ref={canvasRef}
          data-s2d-viewport-canvas
          style={{
            position: 'absolute',
            inset: 0,
            display: 'block',
            background: `rgba(${Math.round((props.clearColor?.[0] ?? DEFAULT_CLEAR[0]) * 255)},${Math.round((props.clearColor?.[1] ?? DEFAULT_CLEAR[1]) * 255)},${Math.round((props.clearColor?.[2] ?? DEFAULT_CLEAR[2]) * 255)},${props.clearColor?.[3] ?? DEFAULT_CLEAR[3] ?? 1})`,
          }}
        />
        <svg
          ref={overlayRef}
          width={size.width}
          height={size.height}
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
          }}
        >
          {overlayContent}
        </svg>
      </div>
    </ToolManagerProvider>
  );
}
