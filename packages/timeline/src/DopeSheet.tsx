/**
 * DopeSheet — canvas-rendered diamond grid of keyframes.
 *
 * Renders all keyframes into a single <canvas> to keep the DOM tiny when an
 * animation has thousands of keys. Mouse interactions implemented here:
 *
 *   - Click on a diamond  → select (replace / shift-add / cmd-toggle)
 *   - Click on empty area → start marquee select
 *   - Drag a selected key → retime (single or multi) with frame snap
 *   - Right-click a key   → context menu (interpolation, delete, copy)
 *   - Hover               → tooltip with time + value
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as RPointerEvent,
} from 'react';
import type {
  AnimationDoc,
  Document,
  Id,
  KeyframeDoc,
} from '@s2d/document';
import {
  DIAMOND_HALF,
  pickKeyframe,
  pickKeyframesInRect,
  renderDopeSheet,
  ROW_HEIGHT,
  type KeyframeTheme,
  type RenderRow,
} from './keyframe-render.js';
import { snapToFrame, type Viewport } from './viewport.js';
import type { KeyframeSelection, KeyframeRef } from './selection.js';
import { buildTrackRows, type TrackListState } from './TrackList.js';

export interface DopeSheetProps {
  doc: Document;
  animation: AnimationDoc;
  viewport: Viewport;
  height: number;
  scrollTop: number;
  fps: number;
  trackState: TrackListState;
  selection: KeyframeSelection;
  rowHeight?: number;
  theme?: Partial<KeyframeTheme>;
  /**
   * Called when the user drags one or more keyframes. The handler should
   * dispatch `setKeyframeValue` (with new `time`) commands through the
   * document store. Coalescing into a single undo entry is handled by
   * `Coalescer` in the parent timeline.
   */
  onRetime?: (
    moves: { trackId: Id; keyframeId: Id; time: number }[],
    gesture: 'start' | 'move' | 'end',
  ) => void;
  /** Open the keyframe context menu at screen-space (x, y). */
  onContextMenu?: (
    event: { x: number; y: number },
    target: { trackId: Id; keyframeId: Id } | null,
  ) => void;
}

const DEFAULT_THEME: KeyframeTheme = {
  fill: '#a8aebc',
  stroke: '#15171c',
  selectedFill: '#ff8a3d',
  selectedStroke: '#15171c',
  interpColor: {
    stepped: '#facc15',
    linear: '#60a5fa',
    bezier: '#4ade80',
  },
  rowBgEven: '#15171c',
  rowBgOdd: '#1c1f26',
  rowLine: '#232732',
};

interface DragState {
  startX: number;
  startY: number;
  /** Original times keyed by `trackId|keyframeId`. */
  baseline: Map<string, { trackId: Id; keyframeId: Id; time: number }>;
}

interface MarqueeState {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  additive: boolean;
}

export function DopeSheet(props: DopeSheetProps): JSX.Element {
  const {
    doc,
    animation,
    viewport,
    height,
    scrollTop,
    fps,
    trackState,
    selection,
    rowHeight = ROW_HEIGHT,
    theme,
    onRetime,
    onContextMenu,
  } = props;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tooltip, setTooltip] = useState<{
    x: number;
    y: number;
    text: string;
  } | null>(null);
  const [marquee, setMarquee] = useState<MarqueeState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  // Re-render the canvas when selection changes externally too.
  const [, force] = useState(0);
  useEffect(() => selection.subscribe(() => force((n) => n + 1)), [selection]);

  const mergedTheme = useMemo<KeyframeTheme>(
    () => ({ ...DEFAULT_THEME, ...theme }),
    [theme],
  );

  const rows: RenderRow[] = useMemo(() => {
    const flat = buildTrackRows(animation, trackState.collapsed, doc);
    const out: RenderRow[] = [];
    let y = -scrollTop;
    for (const r of flat) {
      if (r.kind === 'group' || !r.track) {
        y += rowHeight;
        continue;
      }
      const kfs: KeyframeDoc[] = [];
      for (const kid of r.track.keyframeIds) {
        const kf = animation.keyframes[kid];
        if (kf) kfs.push(kf);
      }
      out.push({
        y,
        height: rowHeight,
        track: r.track,
        keyframes: kfs,
      });
      y += rowHeight;
    }
    return out;
  }, [animation, trackState.collapsed, doc, rowHeight, scrollTop]);

  // Canvas paint.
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

    renderDopeSheet({
      ctx,
      width: viewport.width,
      height,
      viewport,
      rows,
      isSelected: (tid, kid) => selection.has({ trackId: tid, keyframeId: kid }),
      theme: mergedTheme,
    });

    if (marquee) {
      ctx.save();
      const x = Math.min(marquee.startX, marquee.curX);
      const y = Math.min(marquee.startY, marquee.curY);
      const w = Math.abs(marquee.curX - marquee.startX);
      const h = Math.abs(marquee.curY - marquee.startY);
      ctx.fillStyle = 'rgba(110,123,255,0.15)';
      ctx.strokeStyle = 'rgba(110,123,255,0.8)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x + 0.5, y + 0.5, w, h);
      ctx.restore();
    }
  }, [viewport, height, rows, selection, mergedTheme, marquee]);

  const localCoords = (
    e: RPointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>,
  ): { x: number; y: number } => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handlePointerDown = (e: RPointerEvent<HTMLCanvasElement>): void => {
    if (e.button === 2) return; // handled in onContextMenu
    const { x, y } = localCoords(e);
    const hit = pickKeyframe(viewport, rows, x, y, DIAMOND_HALF);
    if (hit) {
      const ref: KeyframeRef = {
        trackId: hit.row.track.id,
        keyframeId: hit.keyframe.id,
      };
      if (e.shiftKey) selection.addToSelection(ref);
      else if (e.metaKey || e.ctrlKey) selection.toggle(ref);
      else if (!selection.has(ref)) selection.selectOnly(ref);

      // Begin drag for retime.
      const baseline = new Map<
        string,
        { trackId: Id; keyframeId: Id; time: number }
      >();
      const selRefs = selection.has(ref) ? selection.list() : [ref];
      for (const r of selRefs) {
        const kf = animation.keyframes[r.keyframeId];
        if (kf) {
          baseline.set(`${r.trackId}|${r.keyframeId}`, {
            trackId: r.trackId,
            keyframeId: r.keyframeId,
            time: kf.time,
          });
        }
      }
      dragRef.current = { startX: x, startY: y, baseline };
      e.currentTarget.setPointerCapture(e.pointerId);
      onRetime?.([], 'start');
    } else {
      // Empty area → marquee.
      setMarquee({
        startX: x,
        startY: y,
        curX: x,
        curY: y,
        additive: e.shiftKey,
      });
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: RPointerEvent<HTMLCanvasElement>): void => {
    const { x, y } = localCoords(e);

    if (dragRef.current) {
      const drag = dragRef.current;
      const dxPx = x - drag.startX;
      const dtSec = dxPx / viewport.zoom;
      const moves: { trackId: Id; keyframeId: Id; time: number }[] = [];
      for (const base of drag.baseline.values()) {
        const next = snapToFrame(base.time + dtSec, fps, 1);
        moves.push({ trackId: base.trackId, keyframeId: base.keyframeId, time: next });
      }
      onRetime?.(moves, 'move');
      return;
    }

    if (marquee) {
      setMarquee({ ...marquee, curX: x, curY: y });
      return;
    }

    // Hover tooltip.
    const hit = pickKeyframe(viewport, rows, x, y, DIAMOND_HALF);
    if (hit) {
      setTooltip({
        x: x + 12,
        y: y + 12,
        text: `t=${hit.keyframe.time.toFixed(3)}s  v=${formatValue(hit.keyframe.value)}`,
      });
    } else if (tooltip) {
      setTooltip(null);
    }
  };

  const handlePointerUp = (e: RPointerEvent<HTMLCanvasElement>): void => {
    if (dragRef.current) {
      onRetime?.([], 'end');
      dragRef.current = null;
    }
    if (marquee) {
      const hits = pickKeyframesInRect(
        viewport,
        rows,
        marquee.startX,
        marquee.startY,
        marquee.curX,
        marquee.curY,
      );
      if (marquee.additive) {
        for (const h of hits) selection.addToSelection(h);
      } else {
        selection.setAll(hits);
      }
      setMarquee(null);
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>): void => {
      e.preventDefault();
      const { x, y } = localCoords(e);
      const hit = pickKeyframe(viewport, rows, x, y, DIAMOND_HALF);
      if (hit) {
        const ref: KeyframeRef = {
          trackId: hit.row.track.id,
          keyframeId: hit.keyframe.id,
        };
        if (!selection.has(ref)) selection.selectOnly(ref);
        onContextMenu?.(
          { x: e.clientX, y: e.clientY },
          { trackId: ref.trackId, keyframeId: ref.keyframeId },
        );
      } else {
        onContextMenu?.({ x: e.clientX, y: e.clientY }, null);
      }
    },
    [viewport, rows, selection, onContextMenu],
  );

  return (
    <div style={{ position: 'relative', width: viewport.width, height }}>
      <canvas
        ref={canvasRef}
        style={{ display: 'block', userSelect: 'none', cursor: 'crosshair' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onContextMenu={handleContextMenu}
      />
      {tooltip && (
        <div
          style={{
            position: 'absolute',
            left: tooltip.x,
            top: tooltip.y,
            background: 'var(--s2d-bg-3, #252934)',
            color: 'var(--s2d-text-1, #e6e8ee)',
            border: '1px solid var(--s2d-border-2, #2e3340)',
            padding: '2px 6px',
            fontSize: 'var(--s2d-fs-xs, 10px)',
            borderRadius: 3,
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
            zIndex: 10,
          }}
        >
          {tooltip.text}
        </div>
      )}
    </div>
  );
}

function formatValue(v: KeyframeDoc['value']): string {
  if (typeof v === 'number') return v.toFixed(3);
  if (typeof v === 'boolean' || typeof v === 'string') return String(v);
  if (Array.isArray(v)) return `[${v.map((n) => (typeof n === 'number' ? n.toFixed(2) : n)).join(', ')}]`;
  return String(v);
}

// Re-export so consumers don't need to import the type from TrackList.
export type { TrackListState };
