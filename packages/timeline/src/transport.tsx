/**
 * Transport bar — play / pause / stop / step / loop / auto-key / fps display.
 *
 * Stateless presentational component; the parent timeline owns
 * `PlaybackController` and `AutoKeyManager` and wires the callbacks.
 */

import type { CSSProperties, ReactNode } from 'react';

export interface TransportProps {
  isPlaying: boolean;
  direction: 1 | -1;
  loop: boolean;
  autoKey: boolean;
  fps: number;
  /** Current playhead in seconds. */
  time: number;
  duration: number;
  onPlayToggle: () => void;
  onStop: () => void;
  onStep: (delta: number) => void;
  onSetDirection?: (d: 1 | -1) => void;
  onLoopToggle: () => void;
  onAutoKeyToggle: () => void;
  onFpsChange?: (fps: number) => void;
  /** Extra controls (mode toggle, etc.) rendered at the right side. */
  extras?: ReactNode;
}

const btn: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 26,
  height: 22,
  border: '1px solid var(--s2d-border-2, #2e3340)',
  background: 'var(--s2d-bg-2, #1c1f26)',
  color: 'var(--s2d-text-1, #e6e8ee)',
  borderRadius: 'var(--s2d-radius-1, 3px)',
  cursor: 'pointer',
  fontSize: 11,
  padding: 0,
};

const btnActive: CSSProperties = {
  ...btn,
  background: 'var(--s2d-accent-bg, rgba(110,123,255,0.16))',
  color: 'var(--s2d-accent-text, #b6beff)',
  borderColor: 'var(--s2d-accent, #6e7bff)',
};

export function Transport(props: TransportProps): JSX.Element {
  const {
    isPlaying,
    direction,
    loop,
    autoKey,
    fps,
    time,
    duration,
    onPlayToggle,
    onStop,
    onStep,
    onSetDirection,
    onLoopToggle,
    onAutoKeyToggle,
    onFpsChange,
    extras,
  } = props;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 8px',
        height: 30,
        background: 'var(--s2d-bg-2, #1c1f26)',
        borderBottom: '1px solid var(--s2d-border-1, #232732)',
        color: 'var(--s2d-text-1, #e6e8ee)',
        fontSize: 11,
        fontFamily: 'var(--s2d-font-mono, ui-monospace, monospace)',
      }}
    >
      <button type="button" style={btn} onClick={() => onStep(-1)} title="Step back 1 frame">«</button>
      <button
        type="button"
        style={direction === -1 && isPlaying ? btnActive : btn}
        onClick={() => onSetDirection?.(-1)}
        title="Play backward"
      >
        ◀
      </button>
      <button
        type="button"
        style={isPlaying ? btnActive : btn}
        onClick={onPlayToggle}
        title={isPlaying ? 'Pause' : 'Play'}
      >
        {isPlaying ? '❚❚' : '▶'}
      </button>
      <button
        type="button"
        style={direction === 1 && isPlaying ? btnActive : btn}
        onClick={() => onSetDirection?.(1)}
        title="Play forward"
      >
        ▶
      </button>
      <button type="button" style={btn} onClick={onStop} title="Stop">■</button>
      <button type="button" style={btn} onClick={() => onStep(1)} title="Step forward 1 frame">»</button>

      <span style={{ width: 8 }} />

      <button
        type="button"
        style={loop ? btnActive : btn}
        onClick={onLoopToggle}
        title="Loop"
      >
        ↺
      </button>

      <button
        type="button"
        style={autoKey ? btnActive : btn}
        onClick={onAutoKeyToggle}
        title="Auto-key"
      >
        AK
      </button>

      <span style={{ width: 8 }} />

      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--s2d-text-2, #a8aebc)' }}>
        fps
        <input
          type="number"
          min={1}
          max={240}
          value={fps}
          onChange={(e) => onFpsChange?.(Number(e.target.value) || 60)}
          style={{
            width: 44,
            height: 18,
            background: 'var(--s2d-bg-1, #15171c)',
            color: 'inherit',
            border: '1px solid var(--s2d-border-2, #2e3340)',
            borderRadius: 2,
            fontSize: 11,
            padding: '0 4px',
            fontFamily: 'inherit',
          }}
        />
      </label>

      <span style={{ color: 'var(--s2d-text-3, #6c7384)' }}>
        {formatTimeFrame(time, fps)} / {formatTimeFrame(duration, fps)}
      </span>

      <span style={{ flex: 1 }} />

      {extras}
    </div>
  );
}

function formatTimeFrame(t: number, fps: number): string {
  const f = Math.round(t * fps);
  return `${t.toFixed(2)}s (${f}f)`;
}
