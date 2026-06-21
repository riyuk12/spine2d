/**
 * CurveEditor — bezier curve view for the currently-selected track(s).
 *
 * Toggled in lieu of (or alongside) the dope sheet. Renders to a canvas
 * via `curve-render.ts`. Tangent handles for the selected keyframe(s) are
 * draggable; drags emit `onTangentChange` which the parent dispatches as a
 * `setKeyframeTangent` command.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as RPointerEvent,
} from 'react';
import type { AnimationDoc, BezierTangent, KeyframeDoc, TrackDoc } from '@s2d/document';
import {
  renderCurve,
  type CurveTheme,
  type CurveViewport,
} from './curve-render.js';
import type { Viewport } from './viewport.js';
import type { KeyframeSelection } from './selection.js';

export interface CurveEditorProps {
  animation: AnimationDoc;
  /** Which tracks to graph (typically the selected tracks). */
  trackIds: readonly string[];
  viewport: Viewport;
  height: number;
  /** Vertical value range; if omitted the editor auto-fits to the data. */
  valueMin?: number;
  valueMax?: number;
  selection: KeyframeSelection;
  theme?: Partial<CurveTheme>;
  /** Emit a new tangent for the dragged handle. */
  onTangentChange?: (
    keyframeId: string,
    side: 'in' | 'out',
    tangent: BezierTangent,
    gesture: 'start' | 'move' | 'end',
  ) => void;
}

const DEFAULT_THEME: CurveTheme = {
  curveStroke: '#a8aebc',
  selectedCurveStroke: '#ff8a3d',
  handleFill: '#6e7bff',
  handleStroke: '#15171c',
  axis: '#3a4051',
  gridLine: '#2e3340',
  text: '#a8aebc',
};

function autoRange(tracks: TrackDoc[], animation: AnimationDoc): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const t of tracks) {
    for (const kid of t.keyframeIds) {
      const kf = animation.keyframes[kid];
      if (!kf) continue;
      const v = typeof kf.value === 'number'
        ? kf.value
        : Array.isArray(kf.value) && typeof kf.value[0] === 'number'
          ? kf.value[0]
          : 0;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  if (!isFinite(lo) || !isFinite(hi) || lo === hi) {
    return [-1, 1];
  }
  // 10% padding.
  const pad = (hi - lo) * 0.1;
  return [lo - pad, hi + pad];
}

interface HandleDrag {
  keyframeId: string;
  side: 'in' | 'out';
  startX: number;
  startY: number;
  baseTangent: BezierTangent;
  /** Most recent tangent emitted during this drag (used on 'end'). */
  lastTangent: BezierTangent;
}

export function CurveEditor(props: CurveEditorProps): JSX.Element {
  const {
    animation,
    trackIds,
    viewport,
    height,
    valueMin,
    valueMax,
    selection,
    theme,
    onTangentChange,
  } = props;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<HandleDrag | null>(null);
  const [, force] = useState(0);
  useEffect(() => selection.subscribe(() => force((n) => n + 1)), [selection]);

  const mergedTheme = useMemo<CurveTheme>(
    () => ({ ...DEFAULT_THEME, ...theme }),
    [theme],
  );

  const tracks = useMemo<TrackDoc[]>(
    () =>
      trackIds
        .map((id) => animation.tracks[id])
        .filter((t): t is TrackDoc => Boolean(t)),
    [trackIds, animation.tracks],
  );

  const [vMin, vMax] = useMemo<[number, number]>(() => {
    if (valueMin != null && valueMax != null) return [valueMin, valueMax];
    return autoRange(tracks, animation);
  }, [tracks, animation, valueMin, valueMax]);

  const curveViewport: CurveViewport = useMemo(
    () => ({ ...viewport, valueMin: vMin, valueMax: vMax, height }),
    [viewport, vMin, vMax, height],
  );

  // Paint.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    canvas.width = Math.round(viewport.width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const selectedIds = new Set(selection.list().map((r) => r.keyframeId));

    for (const t of tracks) {
      const kfs: KeyframeDoc[] = [];
      for (const kid of t.keyframeIds) {
        const kf = animation.keyframes[kid];
        if (kf) kfs.push(kf);
      }
      renderCurve({
        ctx,
        width: viewport.width,
        viewport: curveViewport,
        keyframes: kfs,
        selectedIds,
        theme: mergedTheme,
      });
    }
  }, [
    tracks,
    animation,
    curveViewport,
    height,
    viewport.width,
    selection,
    mergedTheme,
  ]);

  const localCoords = (
    e: RPointerEvent<HTMLCanvasElement>,
  ): { x: number; y: number } => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerDown = useCallback(
    (e: RPointerEvent<HTMLCanvasElement>): void => {
      // Find a hit on a tangent handle of a currently-selected keyframe.
      const { x, y } = localCoords(e);
      const HANDLE_LEN = 40;
      const HANDLE_HIT = 6;
      const selectedIds = new Set(selection.list().map((r) => r.keyframeId));
      for (const t of tracks) {
        for (const kid of t.keyframeIds) {
          if (!selectedIds.has(kid)) continue;
          const kf = animation.keyframes[kid];
          if (!kf || kf.interpolation !== 'bezier') continue;
          const cx = (kf.time - viewport.scroll) * viewport.zoom;
          const v = typeof kf.value === 'number' ? kf.value : 0;
          const t01 = (v - vMin) / (vMax - vMin || 1);
          const cy = height - t01 * height;
          if (kf.inTangent) {
            const hx = cx - HANDLE_LEN * kf.inTangent.dt;
            const hy = cy + HANDLE_LEN * kf.inTangent.dv;
            if (Math.abs(x - hx) <= HANDLE_HIT && Math.abs(y - hy) <= HANDLE_HIT) {
              dragRef.current = {
                keyframeId: kid,
                side: 'in',
                startX: x,
                startY: y,
                baseTangent: { ...kf.inTangent },
                lastTangent: { ...kf.inTangent },
              };
              onTangentChange?.(kid, 'in', kf.inTangent, 'start');
              e.currentTarget.setPointerCapture(e.pointerId);
              return;
            }
          }
          if (kf.outTangent) {
            const hx = cx + HANDLE_LEN * kf.outTangent.dt;
            const hy = cy - HANDLE_LEN * kf.outTangent.dv;
            if (Math.abs(x - hx) <= HANDLE_HIT && Math.abs(y - hy) <= HANDLE_HIT) {
              dragRef.current = {
                keyframeId: kid,
                side: 'out',
                startX: x,
                startY: y,
                baseTangent: { ...kf.outTangent },
                lastTangent: { ...kf.outTangent },
              };
              onTangentChange?.(kid, 'out', kf.outTangent, 'start');
              e.currentTarget.setPointerCapture(e.pointerId);
              return;
            }
          }
        }
      }
    },
    [tracks, animation, viewport, vMin, vMax, height, selection, onTangentChange],
  );

  const handlePointerMove = (e: RPointerEvent<HTMLCanvasElement>): void => {
    const drag = dragRef.current;
    if (!drag) return;
    const { x, y } = localCoords(e);
    const HANDLE_LEN = 40;
    const dx = x - drag.startX;
    const dy = y - drag.startY;
    let dt: number;
    let dv: number;
    if (drag.side === 'in') {
      dt = drag.baseTangent.dt - dx / HANDLE_LEN;
      dv = drag.baseTangent.dv + dy / HANDLE_LEN;
    } else {
      dt = drag.baseTangent.dt + dx / HANDLE_LEN;
      dv = drag.baseTangent.dv - dy / HANDLE_LEN;
    }
    const t: BezierTangent = { dt, dv };
    drag.lastTangent = t;
    onTangentChange?.(drag.keyframeId, drag.side, t, 'move');
  };

  const handlePointerUp = (e: RPointerEvent<HTMLCanvasElement>): void => {
    if (dragRef.current) {
      onTangentChange?.(
        dragRef.current.keyframeId,
        dragRef.current.side,
        dragRef.current.lastTangent,
        'end',
      );
      dragRef.current = null;
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  return (
    <canvas
      ref={canvasRef}
      style={{ display: 'block', cursor: 'crosshair', userSelect: 'none' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    />
  );
}
