/**
 * TimeRuler — horizontal ruler showing seconds + frame ticks.
 *
 * Clicking anywhere sets the playhead. Loop region markers (in/out) are
 * shown as small draggable triangle handles at the top.
 */

import {
  useCallback,
  useEffect,
  useRef,
  type PointerEvent as RPointerEvent,
} from 'react';
import {
  chooseTickSpacing,
  pxToTime,
  timeToPx,
  type Viewport,
} from './viewport.js';

export interface TimeRulerProps {
  viewport: Viewport;
  fps: number;
  height?: number;
  playhead: number;
  loopStart?: number;
  loopEnd?: number;
  /** Called when the user clicks/drags the ruler. */
  onScrub: (time: number) => void;
  onLoopStartChange?: (time: number) => void;
  onLoopEndChange?: (time: number) => void;
}

const DEFAULT_HEIGHT = 24;

export function TimeRuler(props: TimeRulerProps): JSX.Element {
  const {
    viewport,
    fps,
    height = DEFAULT_HEIGHT,
    playhead,
    loopStart,
    loopEnd,
    onScrub,
    onLoopStartChange,
    onLoopEndChange,
  } = props;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragging = useRef<'playhead' | 'loopStart' | 'loopEnd' | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const cssWidth = viewport.width;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.clearRect(0, 0, cssWidth, height);
    ctx.fillStyle = 'var(--s2d-bg-2)';
    // CSS vars won't resolve on a detached context; fall back to literal.
    ctx.fillStyle = '#1c1f26';
    ctx.fillRect(0, 0, cssWidth, height);

    // Major / minor tick spacing.
    const spacing = chooseTickSpacing(viewport.zoom);
    const startTime = viewport.scroll;
    const endTime = startTime + cssWidth / viewport.zoom;
    const firstTick = Math.floor(startTime / spacing) * spacing;

    ctx.strokeStyle = '#3a4051';
    ctx.fillStyle = '#a8aebc';
    ctx.font = '10px var(--s2d-font-mono, monospace)';
    ctx.textBaseline = 'middle';

    // Frame ticks (smaller).
    if (fps > 0 && viewport.zoom / fps >= 3) {
      ctx.strokeStyle = '#2e3340';
      const frameDur = 1 / fps;
      const firstFrame = Math.floor(startTime / frameDur) * frameDur;
      ctx.beginPath();
      for (let t = firstFrame; t <= endTime; t += frameDur) {
        const x = Math.round(timeToPx(viewport, t)) + 0.5;
        ctx.moveTo(x, height - 4);
        ctx.lineTo(x, height);
      }
      ctx.stroke();
    }

    ctx.strokeStyle = '#3a4051';
    ctx.beginPath();
    for (let t = firstTick; t <= endTime; t += spacing) {
      const x = Math.round(timeToPx(viewport, t)) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.fillText(formatTime(t, fps), x + 3, height / 2);
    }
    ctx.stroke();

    // Loop region shading.
    if (loopStart != null && loopEnd != null && loopEnd > loopStart) {
      const x0 = timeToPx(viewport, loopStart);
      const x1 = timeToPx(viewport, loopEnd);
      ctx.fillStyle = 'rgba(255, 138, 61, 0.18)';
      ctx.fillRect(x0, 0, x1 - x0, height);
      ctx.fillStyle = '#ff8a3d';
      // Loop handles (triangles at top).
      drawTriangle(ctx, x0, 0, 6, 'down');
      drawTriangle(ctx, x1, 0, 6, 'down');
    }

    // Playhead line.
    const ph = timeToPx(viewport, playhead);
    ctx.strokeStyle = '#6e7bff';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(ph) + 0.5, 0);
    ctx.lineTo(Math.round(ph) + 0.5, height);
    ctx.stroke();
  }, [viewport, height, fps, playhead, loopStart, loopEnd]);

  const localX = useCallback(
    (e: RPointerEvent<HTMLCanvasElement>): number => {
      const rect = e.currentTarget.getBoundingClientRect();
      return e.clientX - rect.left;
    },
    [],
  );

  const handlePointerDown = (e: RPointerEvent<HTMLCanvasElement>): void => {
    const x = localX(e);
    const t = pxToTime(viewport, x);
    const HANDLE = 6;
    if (loopStart != null && Math.abs(x - timeToPx(viewport, loopStart)) <= HANDLE) {
      dragging.current = 'loopStart';
    } else if (
      loopEnd != null &&
      Math.abs(x - timeToPx(viewport, loopEnd)) <= HANDLE
    ) {
      dragging.current = 'loopEnd';
    } else {
      dragging.current = 'playhead';
      onScrub(t);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: RPointerEvent<HTMLCanvasElement>): void => {
    if (!dragging.current) return;
    const t = pxToTime(viewport, localX(e));
    if (dragging.current === 'playhead') onScrub(t);
    else if (dragging.current === 'loopStart') onLoopStartChange?.(t);
    else if (dragging.current === 'loopEnd') onLoopEndChange?.(t);
  };

  const handlePointerUp = (e: RPointerEvent<HTMLCanvasElement>): void => {
    dragging.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignored */
    }
  };

  return (
    <canvas
      ref={canvasRef}
      style={{ display: 'block', cursor: 'ew-resize', userSelect: 'none' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    />
  );
}

function drawTriangle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  dir: 'up' | 'down',
): void {
  ctx.beginPath();
  if (dir === 'down') {
    ctx.moveTo(cx - size, cy);
    ctx.lineTo(cx + size, cy);
    ctx.lineTo(cx, cy + size);
  } else {
    ctx.moveTo(cx - size, cy);
    ctx.lineTo(cx + size, cy);
    ctx.lineTo(cx, cy - size);
  }
  ctx.closePath();
  ctx.fill();
}

function formatTime(t: number, fps: number): string {
  if (t < 0.001 && t > -0.001) return '0s';
  if (Math.abs(t) >= 1) return `${t.toFixed(2)}s`;
  if (fps > 0) {
    const frames = Math.round(t * fps);
    return `${frames}f`;
  }
  return `${Math.round(t * 1000)}ms`;
}
