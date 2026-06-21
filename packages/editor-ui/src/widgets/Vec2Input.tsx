import type { CSSProperties } from 'react';
import { NumberDrag } from './NumberDrag';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec2InputProps {
  value: Vec2;
  onChange: (v: Vec2) => void;
  step?: number;
  precision?: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  label?: string;
  style?: CSSProperties;
}

export function Vec2Input({
  value,
  onChange,
  step,
  precision,
  min,
  max,
  disabled,
  label,
  style,
}: Vec2InputProps): JSX.Element {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, ...style }}>
      {label && (
        <div
          style={{
            fontSize: 'var(--s2d-fs-sm)',
            color: 'var(--s2d-text-3)',
          }}
        >
          {label}
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
        <NumberDrag
          value={value.x}
          onChange={(x) => onChange({ ...value, x })}
          label="X"
          {...(step !== undefined ? { step } : {})}
          {...(precision !== undefined ? { precision } : {})}
          {...(min !== undefined ? { min } : {})}
          {...(max !== undefined ? { max } : {})}
          {...(disabled !== undefined ? { disabled } : {})}
        />
        <NumberDrag
          value={value.y}
          onChange={(y) => onChange({ ...value, y })}
          label="Y"
          {...(step !== undefined ? { step } : {})}
          {...(precision !== undefined ? { precision } : {})}
          {...(min !== undefined ? { min } : {})}
          {...(max !== undefined ? { max } : {})}
          {...(disabled !== undefined ? { disabled } : {})}
        />
      </div>
    </div>
  );
}
