import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Command } from 'lucide-react';
import { useUIStore } from '../store/uiStore';

export interface CommandAction {
  id: string;
  title: string;
  /** Group label, e.g. "File", "Edit", "View". */
  group?: string;
  /** Optional pretty-printed hotkey string. */
  hotkey?: string;
  /** Icon node. */
  icon?: ReactNode;
  run: () => void;
  /** Optional keywords to bias matching. */
  keywords?: string[];
}

export interface CommandPaletteProps {
  actions: CommandAction[];
}

/**
 * Tiny subsequence-match scorer:
 * - lower score is better; -1 means no match.
 * - all query chars must appear in order.
 */
function fuzzyScore(query: string, target: string): number {
  if (!query) return 0;
  const q = query.toLowerCase();
  const t = target.toLowerCase();
  let qi = 0;
  let score = 0;
  let lastIdx = -1;
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] === q[qi]) {
      const gap = lastIdx === -1 ? 0 : i - lastIdx - 1;
      score += gap;
      lastIdx = i;
      qi++;
    }
  }
  return qi === q.length ? score : -1;
}

export function CommandPalette({ actions }: CommandPaletteProps): JSX.Element {
  const open = useUIStore((s) => s.commandPaletteOpen);
  const close = useUIStore((s) => s.closeCommandPalette);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setHighlight(0);
    }
  }, [open]);

  const filtered = useMemo(() => {
    if (!query) return actions.slice(0, 50);
    const scored = actions
      .map((a) => {
        const haystack = [a.title, a.group ?? '', ...(a.keywords ?? [])].join(
          ' ',
        );
        return { a, score: fuzzyScore(query, haystack) };
      })
      .filter((s) => s.score >= 0)
      .sort((a, b) => a.score - b.score)
      .slice(0, 50)
      .map((s) => s.a);
    return scored;
  }, [actions, query]);

  useEffect(() => {
    if (highlight >= filtered.length) setHighlight(0);
  }, [filtered, highlight]);

  const run = useCallback(
    (a: CommandAction) => {
      close();
      // Defer so dialog unmount completes first.
      queueMicrotask(() => a.run());
    },
    [close],
  );

  return (
    <Dialog.Root open={open} onOpenChange={(v) => !v && close()}>
      <Dialog.Portal>
        <Dialog.Overlay
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.45)',
            zIndex: 'var(--s2d-z-modal)',
          }}
        />
        <Dialog.Content
          style={{
            position: 'fixed',
            top: '14%',
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'min(560px, 92vw)',
            background: 'var(--s2d-bg-1)',
            border: '1px solid var(--s2d-border-2)',
            borderRadius: 'var(--s2d-radius-3)',
            boxShadow: 'var(--s2d-shadow-3)',
            zIndex: 'var(--s2d-z-modal)',
            overflow: 'hidden',
          }}
          aria-describedby={undefined}
        >
          <Dialog.Title style={{ display: 'none' }}>Command Palette</Dialog.Title>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '10px 14px',
              borderBottom: '1px solid var(--s2d-border-1)',
            }}
          >
            <Command size={14} color="var(--s2d-text-3)" />
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlight(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setHighlight((h) => Math.min(filtered.length - 1, h + 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setHighlight((h) => Math.max(0, h - 1));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  const sel = filtered[highlight];
                  if (sel) run(sel);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  close();
                }
              }}
              placeholder="Type a command…"
              style={{
                flex: 1,
                background: 'transparent',
                border: 0,
                outline: 'none',
                color: 'var(--s2d-text-1)',
                fontSize: 'var(--s2d-fs-lg)',
                padding: 4,
              }}
            />
          </div>
          <ul
            style={{
              listStyle: 'none',
              margin: 0,
              padding: 4,
              maxHeight: 360,
              overflow: 'auto',
            }}
          >
            {filtered.length === 0 && (
              <li
                style={{
                  padding: 16,
                  color: 'var(--s2d-text-3)',
                  textAlign: 'center',
                  fontSize: 'var(--s2d-fs-md)',
                }}
              >
                No commands match &ldquo;{query}&rdquo;
              </li>
            )}
            {filtered.map((a, i) => {
              const active = i === highlight;
              return (
                <li
                  key={a.id}
                  onMouseEnter={() => setHighlight(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    run(a);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '6px 10px',
                    borderRadius: 'var(--s2d-radius-1)',
                    background: active
                      ? 'var(--s2d-bg-hover)'
                      : 'transparent',
                    cursor: 'pointer',
                  }}
                >
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    {a.icon && (
                      <span style={{ color: 'var(--s2d-text-3)' }}>
                        {a.icon}
                      </span>
                    )}
                    <span
                      style={{
                        color: 'var(--s2d-text-1)',
                        fontSize: 'var(--s2d-fs-md)',
                      }}
                    >
                      {a.title}
                    </span>
                    {a.group && (
                      <span
                        style={{
                          color: 'var(--s2d-text-3)',
                          fontSize: 'var(--s2d-fs-sm)',
                        }}
                      >
                        · {a.group}
                      </span>
                    )}
                  </span>
                  {a.hotkey && (
                    <kbd
                      style={{
                        fontFamily: 'var(--s2d-font-mono)',
                        fontSize: 'var(--s2d-fs-xs)',
                        color: 'var(--s2d-text-3)',
                      }}
                    >
                      {a.hotkey}
                    </kbd>
                  )}
                </li>
              );
            })}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
