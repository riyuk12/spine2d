import type { ReactNode } from 'react';
import { useUIStore } from '../store/uiStore';

export interface StatusBarProps {
  /** Optional right-side custom content. */
  rightSlot?: ReactNode;
}

function Pill({ label, value }: { label: string; value: ReactNode }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        fontSize: 'var(--s2d-fs-sm)',
        color: 'var(--s2d-text-2)',
      }}
    >
      <span style={{ color: 'var(--s2d-text-3)' }}>{label}</span>
      <span
        style={{
          fontFamily: 'var(--s2d-font-mono)',
          color: 'var(--s2d-text-1)',
        }}
      >
        {value}
      </span>
    </span>
  );
}

export function StatusBar({ rightSlot }: StatusBarProps): JSX.Element {
  const telemetry = useUIStore((s) => s.telemetry);
  const tool = useUIStore((s) => s.activeTool);

  const fpsColor =
    telemetry.fps >= 55
      ? 'var(--s2d-success)'
      : telemetry.fps >= 30
        ? 'var(--s2d-warn)'
        : 'var(--s2d-error)';

  return (
    <footer
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        height: 'var(--s2d-statusbar-h)',
        background: 'var(--s2d-bg-1)',
        borderTop: '1px solid var(--s2d-border-1)',
        padding: '0 8px',
        gap: 12,
        flex: '0 0 auto',
      }}
    >
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            fontSize: 'var(--s2d-fs-sm)',
            color: 'var(--s2d-text-2)',
          }}
        >
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: 999,
              background: 'var(--s2d-success)',
            }}
          />
          {telemetry.state}
        </span>
        <span
          style={{
            fontSize: 'var(--s2d-fs-sm)',
            color: 'var(--s2d-text-3)',
          }}
        >
          tool:{' '}
          <span style={{ color: 'var(--s2d-text-1)' }}>{tool}</span>
        </span>
      </div>

      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 16 }}>
        <Pill
          label="x"
          value={telemetry.cursorX.toFixed(1)}
        />
        <Pill
          label="y"
          value={telemetry.cursorY.toFixed(1)}
        />
        <Pill
          label="zoom"
          value={`${Math.round(telemetry.zoom * 100)}%`}
        />
        <Pill
          label="fps"
          value={
            <span style={{ color: fpsColor }}>
              {telemetry.fps.toFixed(0)}
            </span>
          }
        />
        {rightSlot}
      </div>
    </footer>
  );
}
