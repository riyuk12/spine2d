import type { CSSProperties } from 'react';
import { NumberDrag } from './NumberDrag';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec3InputProps {
  value: Vec3;
  onChange: (v: Vec3) => void;
  step?: number;
  precision?: number;
  min?: number;
  max?: number;
  disabled?: boolean;
  label?: string;
  style?: CSSProperties;
}

export function Vec3Input({
  value,
  onChange,
  step,
  precision,
  min,
  max,
  disabled,
  label,
  style,
}: Vec3InputProps): JSX.Element {
  const passthrough = {
    ...(step !== undefined ? { step } : {}),
    ...(precision !== undefined ? { precision } : {}),
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(disabled !== undefined ? { disabled } : {}),
  };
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
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr 1fr',
          gap: 4,
        }}
      >
        <NumberDrag
          value={value.x}
          onChange={(x) => onChange({ ...value, x })}
          label="X"
          {...passthrough}
        />
        <NumberDrag
          value={value.y}
          onChange={(y) => onChange({ ...value, y })}
          label="Y"
          {...passthrough}
        />
        <NumberDrag
          value={value.z}
          onChange={(z) => onChange({ ...value, z })}
          label="Z"
          {...passthrough}
        />
      </div>
    </div>
  );
}
