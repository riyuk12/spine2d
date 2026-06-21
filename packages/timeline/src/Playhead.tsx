/**
 * Playhead — vertical line + draggable head.
 *
 * Snaps to frames according to `snap` policy:
 *   - 'frame'    → every frame at fps
 *   - 'nFrames'  → every `snapN` frames
 *   - 'off'      → no snap (continuous time)
 *
 * The Playhead does not own time — it's a controlled component. Drag emits
 * time changes via `onTimeChange`; debounced inspector updates are the
 * caller's concern (see `Timeline.tsx`).
 */

import {
  useCallback,
  useRef,
  type PointerEvent as RPointerEvent,
} from 'react';
import { pxToTime, snapToFrame, timeToPx, type Viewport } from './viewport.js';

export type PlayheadSnap =
  | { kind: 'off' }
  | { kind: 'frame' }
  | { kind: 'nFrames'; n: number };

export interface PlayheadProps {
  viewport: Viewport;
  fps: number;
  time: number;
  height: number;
  snap?: PlayheadSnap;
  onTimeChange: (time: number) => void;
}

export function Playhead(props: PlayheadProps): JSX.Element {
  const { viewport, fps, time, height, snap = { kind: 'frame' }, onTimeChange } = props;
  const dragging = useRef(false);

  const applySnap = useCallback(
    (t: number): number => {
      if (snap.kind === 'off') return t;
      if (snap.kind === 'frame') return snapToFrame(t, fps, 1);
      return snapToFrame(t, fps, Math.max(1, snap.n | 0));
    },
    [snap, fps],
  );

  const x = timeToPx(viewport, time);

  const handlePointerDown = (e: RPointerEvent<HTMLDivElement>): void => {
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: RPointerEvent<HTMLDivElement>): void => {
    if (!dragging.current) return;
    // We need the parent's left edge; the Playhead overlays a track area,
    // so we compute from event clientX minus the parent's bounding box.
    const parent = e.currentTarget.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const t = applySnap(pxToTime(viewport, localX));
    onTimeChange(t);
  };

  const handlePointerUp = (e: RPointerEvent<HTMLDivElement>): void => {
    dragging.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignored */
    }
  };

  // The wrapper is a positioned overlay; the head is a small handle on top.
  return (
    <div
      style={{
        position: 'absolute',
        left: x,
        top: 0,
        width: 1,
        height,
        background: 'var(--s2d-accent, #6e7bff)',
        pointerEvents: 'none',
        zIndex: 5,
      }}
    >
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{
          position: 'absolute',
          left: -6,
          top: -8,
          width: 13,
          height: 14,
          background: 'var(--s2d-accent, #6e7bff)',
          clipPath: 'polygon(50% 100%, 0 30%, 0 0, 100% 0, 100% 30%)',
          cursor: 'ew-resize',
          pointerEvents: 'auto',
        }}
        aria-label="Timeline playhead"
        role="slider"
        aria-valuenow={time}
      />
    </div>
  );
}
