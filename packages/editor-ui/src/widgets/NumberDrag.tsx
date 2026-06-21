import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';

export interface NumberDragProps {
  value: number;
  onChange: (v: number) => void;
  /** Optional commit callback when interaction ends (mouseup or blur). */
  onCommit?: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Pixels of horizontal drag per `step`. Default: 4. */
  sensitivity?: number;
  /** Decimals shown when displayed. Default: 2. */
  precision?: number;
  label?: ReactNode;
  suffix?: ReactNode;
  width?: number | string;
  disabled?: boolean;
  ariaLabel?: string;
  style?: CSSProperties;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function fmt(n: number, precision: number): string {
  if (!Number.isFinite(n)) return '0';
  // Trim insignificant trailing zeros up to precision.
  const fixed = n.toFixed(precision);
  return fixed.replace(/\.?0+$/, '');
}

/**
 * Blender-style scrub input:
 *  - Click + horizontal drag updates value (sensitivity-scaled).
 *  - Double-click switches to text-edit mode; Enter commits, Esc cancels.
 *  - Shift = 10x, Alt = 0.1x sensitivity.
 */
export function NumberDrag({
  value,
  onChange,
  onCommit,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
  step = 1,
  sensitivity = 4,
  precision = 2,
  label,
  suffix,
  width = '100%',
  disabled = false,
  ariaLabel,
  style,
}: NumberDragProps): JSX.Element {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string>(() => fmt(value, precision));
  const [dragging, setDragging] = useState(false);

  const dragState = useRef<{
    startX: number;
    startValue: number;
    pointerId: number;
  } | null>(null);

  // Sync external value into draft when not editing.
  useEffect(() => {
    if (!editing) setDraft(fmt(value, precision));
  }, [value, precision, editing]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled || editing) return;
      if (e.button !== 0) return;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      dragState.current = {
        startX: e.clientX,
        startValue: value,
        pointerId: e.pointerId,
      };
      setDragging(true);
      e.preventDefault();
    },
    [value, disabled, editing],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const st = dragState.current;
      if (!st || st.pointerId !== e.pointerId) return;
      let mult = 1;
      if (e.shiftKey) mult *= 10;
      if (e.altKey) mult *= 0.1;
      const deltaPx = e.clientX - st.startX;
      const delta = (deltaPx / sensitivity) * step * mult;
      const next = clamp(st.startValue + delta, min, max);
      onChange(next);
    },
    [sensitivity, step, min, max, onChange],
  );

  const endDrag = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const st = dragState.current;
      if (!st || st.pointerId !== e.pointerId) return;
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      dragState.current = null;
      setDragging(false);
      onCommit?.(value);
    },
    [value, onCommit],
  );

  const enterEdit = useCallback(() => {
    if (disabled) return;
    setDraft(fmt(value, precision));
    setEditing(true);
  }, [value, precision, disabled]);

  const commit = useCallback(() => {
    const parsed = Number.parseFloat(draft);
    if (Number.isFinite(parsed)) {
      const next = clamp(parsed, min, max);
      onChange(next);
      onCommit?.(next);
    }
    setEditing(false);
  }, [draft, min, max, onChange, onCommit]);

  const cancel = useCallback(() => {
    setDraft(fmt(value, precision));
    setEditing(false);
  }, [value, precision]);

  if (editing) {
    return (
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          width,
          height: 'var(--s2d-control-h)',
          background: 'var(--s2d-bg-3)',
          border: '1px solid var(--s2d-accent)',
          borderRadius: 'var(--s2d-radius-1)',
          padding: '0 6px',
          ...style,
        }}
      >
        {label && (
          <span
            style={{
              color: 'var(--s2d-text-3)',
              fontSize: 'var(--s2d-fs-sm)',
              marginRight: 6,
            }}
          >
            {label}
          </span>
        )}
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            else if (e.key === 'Escape') cancel();
          }}
          onBlur={commit}
          onFocus={(e) => e.currentTarget.select()}
          style={{
            background: 'transparent',
            border: 0,
            outline: 'none',
            color: 'var(--s2d-text-1)',
            width: '100%',
            fontSize: 'var(--s2d-fs-md)',
            fontFamily: 'var(--s2d-font-mono)',
          }}
          aria-label={ariaLabel ?? 'number'}
        />
        {suffix && (
          <span
            style={{
              color: 'var(--s2d-text-3)',
              fontSize: 'var(--s2d-fs-sm)',
              marginLeft: 4,
            }}
          >
            {suffix}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      role="spinbutton"
      aria-label={ariaLabel ?? 'number'}
      aria-valuenow={value}
      tabIndex={disabled ? -1 : 0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={enterEdit}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === 'Enter' || e.key === 'F2') enterEdit();
        else if (e.key === 'ArrowUp') {
          e.preventDefault();
          onChange(clamp(value + step * (e.shiftKey ? 10 : 1), min, max));
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          onChange(clamp(value - step * (e.shiftKey ? 10 : 1), min, max));
        }
      }}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        width,
        height: 'var(--s2d-control-h)',
        background: dragging ? 'var(--s2d-bg-active)' : 'var(--s2d-bg-2)',
        border: '1px solid var(--s2d-border-2)',
        borderRadius: 'var(--s2d-radius-1)',
        padding: '0 6px',
        cursor: disabled ? 'not-allowed' : 'ew-resize',
        color: disabled ? 'var(--s2d-text-disabled)' : 'var(--s2d-text-1)',
        fontFamily: 'var(--s2d-font-mono)',
        fontSize: 'var(--s2d-fs-md)',
        userSelect: 'none',
        ...style,
      }}
    >
      {label && (
        <span
          style={{
            color: 'var(--s2d-text-3)',
            fontSize: 'var(--s2d-fs-sm)',
            marginRight: 6,
          }}
        >
          {label}
        </span>
      )}
      <span style={{ flex: 1, textAlign: 'right' }}>{fmt(value, precision)}</span>
      {suffix && (
        <span
          style={{
            color: 'var(--s2d-text-3)',
            fontSize: 'var(--s2d-fs-sm)',
            marginLeft: 4,
          }}
        >
          {suffix}
        </span>
      )}
    </div>
  );
}
