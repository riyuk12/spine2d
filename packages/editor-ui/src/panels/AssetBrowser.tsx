import { Search, Upload } from 'lucide-react';
import { Panel } from '../widgets/Panel';
import { IconButton } from '../widgets/IconButton';
import { useUIStore } from '../store/uiStore';

export interface AssetItem {
  id: string;
  name: string;
  /** width × height in source px. */
  width: number;
  height: number;
  /** Optional thumbnail URL — if absent, a colored placeholder is drawn. */
  thumb?: string;
  /** Hash → stable hue. */
  hue?: number;
}

export interface AssetBrowserProps {
  items: AssetItem[];
  onImport?: () => void;
}

function hashHue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h) % 360;
}

export function AssetBrowser({ items, onImport }: AssetBrowserProps): JSX.Element {
  const selection = useUIStore((s) => s.selection);
  const setSelection = useUIStore((s) => s.setSelection);

  return (
    <Panel
      title="Assets"
      toolbar={
        <>
          <IconButton size="sm" tooltip="Search" aria-label="Search">
            <Search size={12} />
          </IconButton>
          <IconButton
            size="sm"
            tooltip="Import"
            aria-label="Import"
            onClick={onImport}
          >
            <Upload size={12} />
          </IconButton>
        </>
      }
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))',
          gap: 6,
        }}
      >
        {items.map((it) => {
          const hue = it.hue ?? hashHue(it.id);
          const selected =
            selection.kind === 'asset' && selection.id === it.id;
          return (
            <button
              key={it.id}
              type="button"
              onClick={() =>
                setSelection({ kind: 'asset', id: it.id, label: it.name })
              }
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'stretch',
                gap: 4,
                padding: 4,
                borderRadius: 'var(--s2d-radius-2)',
                background: selected
                  ? 'var(--s2d-accent-bg)'
                  : 'var(--s2d-bg-2)',
                border: selected
                  ? '1px solid var(--s2d-accent)'
                  : '1px solid var(--s2d-border-1)',
                cursor: 'pointer',
                textAlign: 'left',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: '100%',
                  aspectRatio: '1 / 1',
                  borderRadius: 'var(--s2d-radius-1)',
                  background: it.thumb
                    ? `center / cover no-repeat url(${it.thumb})`
                    : `linear-gradient(135deg, hsl(${hue} 60% 40%), hsl(${(hue + 40) % 360} 60% 25%))`,
                  border: '1px solid var(--s2d-border-2)',
                }}
              />
              <div
                style={{
                  fontSize: 'var(--s2d-fs-sm)',
                  color: 'var(--s2d-text-1)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {it.name}
              </div>
              <div
                style={{
                  fontSize: 'var(--s2d-fs-xs)',
                  color: 'var(--s2d-text-3)',
                  fontFamily: 'var(--s2d-font-mono)',
                }}
              >
                {it.width}×{it.height}
              </div>
            </button>
          );
        })}
      </div>
    </Panel>
  );
}
