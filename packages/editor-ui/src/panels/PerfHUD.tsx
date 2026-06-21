import type { ReactNode } from 'react';
import { useUIStore } from '../store/uiStore';

export interface PerfHUDProps {
  /** Whether to render the HUD. Caller typically gates this in dev only. */
  enabled?: boolean;
}

function row(label: string, value: ReactNode, color?: string) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: 12,
        fontFamily: 'var(--s2d-font-mono)',
        fontSize: 'var(--s2d-fs-sm)',
        color: 'var(--s2d-text-2)',
      }}
    >
      <span>{label}</span>
      <span style={{ color: color ?? 'var(--s2d-text-1)' }}>{value}</span>
    </div>
  );
}

export function PerfHUD({ enabled = true }: PerfHUDProps): JSX.Element | null {
  const enabledStore = useUIStore((s) => s.panels.perfHud);
  const t = useUIStore((s) => s.telemetry);
  if (!enabled || !enabledStore) return null;

  const fpsColor =
    t.fps >= 55
      ? 'var(--s2d-success)'
      : t.fps >= 30
        ? 'var(--s2d-warn)'
        : 'var(--s2d-error)';

  return (
    <div
      style={{
        position: 'fixed',
        top: 'calc(var(--s2d-topbar-h) + 8px)',
        right: 'calc(var(--s2d-tools-w) + 8px)',
        background: 'rgba(12,13,16,0.85)',
        border: '1px solid var(--s2d-border-2)',
        borderRadius: 'var(--s2d-radius-2)',
        padding: '6px 10px',
        minWidth: 160,
        zIndex: 'var(--s2d-z-overlay)' as unknown as number,
        boxShadow: 'var(--s2d-shadow-2)',
        backdropFilter: 'blur(6px)',
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          fontSize: 'var(--s2d-fs-xs)',
          color: 'var(--s2d-text-3)',
          textTransform: 'uppercase',
          letterSpacing: 0.4,
          marginBottom: 4,
        }}
      >
        Perf
      </div>
      {row('FPS', t.fps.toFixed(0), fpsColor)}
      {row('Draw calls', t.drawCalls.toString())}
      {row('Vertices', t.vertexCount.toLocaleString())}
      {row('Zoom', `${Math.round(t.zoom * 100)}%`)}
    </div>
  );
}
