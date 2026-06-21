import { useCallback, useMemo, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { NumberDrag } from './NumberDrag';

export interface RGBA {
  r: number; // 0..255
  g: number;
  b: number;
  a: number; // 0..1
}

export interface ColorPickerProps {
  value: RGBA;
  onChange: (v: RGBA) => void;
  /** Show alpha slider. Default: true. */
  alpha?: boolean;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function toHex(c: RGBA): string {
  const h = (n: number) =>
    Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

function parseHex(s: string): RGBA | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(s.trim());
  if (!m || !m[1]) return null;
  const h = m[1];
  return {
    r: Number.parseInt(h.slice(0, 2), 16),
    g: Number.parseInt(h.slice(2, 4), 16),
    b: Number.parseInt(h.slice(4, 6), 16),
    a: 1,
  };
}

function rgbaCss(c: RGBA): string {
  return `rgba(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}, ${c.a})`;
}

export function ColorPicker({
  value,
  onChange,
  alpha = true,
}: ColorPickerProps): JSX.Element {
  const [hexDraft, setHexDraft] = useState(toHex(value));

  const onHexCommit = useCallback(() => {
    const parsed = parseHex(hexDraft);
    if (parsed) onChange({ ...parsed, a: value.a });
    else setHexDraft(toHex(value));
  }, [hexDraft, value, onChange]);

  const swatch = useMemo(() => rgbaCss(value), [value]);

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label="Pick color"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            height: 'var(--s2d-control-h)',
            padding: '0 6px',
            background: 'var(--s2d-bg-2)',
            border: '1px solid var(--s2d-border-2)',
            borderRadius: 'var(--s2d-radius-1)',
            color: 'var(--s2d-text-1)',
            fontFamily: 'var(--s2d-font-mono)',
            fontSize: 'var(--s2d-fs-md)',
          }}
        >
          <span
            style={{
              width: 14,
              height: 14,
              borderRadius: 2,
              border: '1px solid var(--s2d-border-strong)',
              background: `
                linear-gradient(${swatch}, ${swatch}),
                repeating-conic-gradient(#444 0% 25%, #888 0% 50%) 50% / 8px 8px`,
            }}
          />
          {toHex(value).toUpperCase()}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          sideOffset={6}
          style={{
            background: 'var(--s2d-bg-2)',
            border: '1px solid var(--s2d-border-2)',
            borderRadius: 'var(--s2d-radius-3)',
            padding: 12,
            boxShadow: 'var(--s2d-shadow-2)',
            zIndex: 'var(--s2d-z-popover)' as unknown as number,
            width: 240,
          }}
        >
          <div
            style={{
              height: 32,
              width: '100%',
              borderRadius: 4,
              border: '1px solid var(--s2d-border-strong)',
              background: `
                linear-gradient(${swatch}, ${swatch}),
                repeating-conic-gradient(#444 0% 25%, #888 0% 50%) 50% / 12px 12px`,
              marginBottom: 10,
            }}
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <NumberDrag
              value={value.r}
              onChange={(r) => onChange({ ...value, r: clamp(r, 0, 255) })}
              label="R"
              min={0}
              max={255}
              step={1}
              precision={0}
            />
            <NumberDrag
              value={value.g}
              onChange={(g) => onChange({ ...value, g: clamp(g, 0, 255) })}
              label="G"
              min={0}
              max={255}
              step={1}
              precision={0}
            />
            <NumberDrag
              value={value.b}
              onChange={(b) => onChange({ ...value, b: clamp(b, 0, 255) })}
              label="B"
              min={0}
              max={255}
              step={1}
              precision={0}
            />
            {alpha && (
              <NumberDrag
                value={value.a}
                onChange={(a) => onChange({ ...value, a: clamp(a, 0, 1) })}
                label="A"
                min={0}
                max={1}
                step={0.01}
                precision={2}
              />
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span
                style={{
                  fontSize: 'var(--s2d-fs-sm)',
                  color: 'var(--s2d-text-3)',
                }}
              >
                Hex
              </span>
              <input
                value={hexDraft}
                onChange={(e) => setHexDraft(e.target.value)}
                onBlur={onHexCommit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onHexCommit();
                }}
                style={{
                  flex: 1,
                  background: 'var(--s2d-bg-3)',
                  border: '1px solid var(--s2d-border-2)',
                  borderRadius: 'var(--s2d-radius-1)',
                  color: 'var(--s2d-text-1)',
                  fontFamily: 'var(--s2d-font-mono)',
                  fontSize: 'var(--s2d-fs-md)',
                  padding: '2px 6px',
                  height: 'var(--s2d-control-h)',
                  outline: 'none',
                }}
              />
            </div>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
