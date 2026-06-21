import { Panel } from '../widgets/Panel';
import { Plus } from 'lucide-react';
import { IconButton } from '../widgets/IconButton';

export interface SMState {
  id: string;
  name: string;
  x: number;
  y: number;
  /** Whether it's the entry/default state. */
  entry?: boolean;
}

export interface SMTransition {
  id: string;
  fromId: string;
  toId: string;
  label?: string;
}

export interface StateMachineEditorProps {
  states: SMState[];
  transitions: SMTransition[];
}

const NODE_W = 110;
const NODE_H = 36;

export function StateMachineEditor({
  states,
  transitions,
}: StateMachineEditorProps): JSX.Element {
  const stateMap = new Map(states.map((s) => [s.id, s]));

  return (
    <Panel
      title="State Machine"
      flush
      toolbar={
        <IconButton size="sm" tooltip="Add state">
          <Plus size={12} />
        </IconButton>
      }
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          background:
            'radial-gradient(circle at 1px 1px, var(--s2d-border-1) 1px, transparent 0) 0 0 / 16px 16px var(--s2d-bg-0)',
          overflow: 'auto',
        }}
      >
        <svg
          width="100%"
          height="100%"
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        >
          <defs>
            <marker
              id="sm-arrow"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--s2d-text-3)" />
            </marker>
          </defs>
          {transitions.map((t) => {
            const a = stateMap.get(t.fromId);
            const b = stateMap.get(t.toId);
            if (!a || !b) return null;
            const x1 = a.x + NODE_W / 2;
            const y1 = a.y + NODE_H / 2;
            const x2 = b.x + NODE_W / 2;
            const y2 = b.y + NODE_H / 2;
            const mx = (x1 + x2) / 2;
            const my = (y1 + y2) / 2;
            return (
              <g key={t.id}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="var(--s2d-text-3)"
                  strokeWidth={1.2}
                  markerEnd="url(#sm-arrow)"
                />
                {t.label && (
                  <text
                    x={mx}
                    y={my - 4}
                    fill="var(--s2d-text-2)"
                    fontSize={10}
                    textAnchor="middle"
                    style={{ pointerEvents: 'auto' }}
                  >
                    {t.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        {states.map((s) => (
          <div
            key={s.id}
            style={{
              position: 'absolute',
              left: s.x,
              top: s.y,
              width: NODE_W,
              height: NODE_H,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: s.entry
                ? 'var(--s2d-accent-bg)'
                : 'var(--s2d-bg-2)',
              border: `1px solid ${s.entry ? 'var(--s2d-accent)' : 'var(--s2d-border-2)'}`,
              borderRadius: 'var(--s2d-radius-3)',
              color: 'var(--s2d-text-1)',
              fontSize: 'var(--s2d-fs-md)',
              boxShadow: 'var(--s2d-shadow-1)',
              cursor: 'grab',
            }}
          >
            {s.entry && (
              <span
                style={{
                  position: 'absolute',
                  top: -8,
                  right: -8,
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  background: 'var(--s2d-accent)',
                  color: 'var(--s2d-bg-0)',
                  fontSize: 9,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 'var(--s2d-fw-bold)',
                }}
                title="Entry state"
              >
                ▶
              </span>
            )}
            {s.name}
          </div>
        ))}
      </div>
    </Panel>
  );
}
