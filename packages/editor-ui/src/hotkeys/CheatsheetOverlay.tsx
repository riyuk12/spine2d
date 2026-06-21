import { useMemo } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useUIStore } from '../store/uiStore';
import { hotkeys, type HotkeyBinding } from './registry';

interface Group {
  context: string;
  bindings: HotkeyBinding[];
}

function groupBindings(list: readonly HotkeyBinding[]): Group[] {
  const map = new Map<string, HotkeyBinding[]>();
  for (const b of list) {
    if (!b.description) continue;
    const arr = map.get(b.context) ?? [];
    arr.push(b);
    map.set(b.context, arr);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => (a === 'global' ? -1 : b === 'global' ? 1 : a.localeCompare(b)))
    .map(([context, bindings]) => ({ context, bindings }));
}

function prettyKey(spec: string): string {
  return spec
    .split('+')
    .map((s) => {
      const k = s.trim();
      if (/^mod$/i.test(k)) return navigator.platform.includes('Mac') ? '⌘' : 'Ctrl';
      if (/^shift$/i.test(k)) return '⇧';
      if (/^alt$|^option$/i.test(k)) return '⌥';
      if (/^ctrl$|^control$/i.test(k)) return '⌃';
      return k.length === 1 ? k.toUpperCase() : k;
    })
    .join(' ');
}

export function CheatsheetOverlay(): JSX.Element {
  const open = useUIStore((s) => s.cheatsheetOpen);
  const close = useUIStore((s) => s.closeCheatsheet);
  const groups = useMemo(() => groupBindings(hotkeys.list()), [open]);

  return (
    <Dialog.Root open={open} onOpenChange={(v) => !v && close()}>
      <Dialog.Portal>
        <Dialog.Overlay
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.55)',
            zIndex: 'var(--s2d-z-modal)',
          }}
        />
        <Dialog.Content
          style={{
            position: 'fixed',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: 'min(720px, 90vw)',
            maxHeight: '80vh',
            background: 'var(--s2d-bg-1)',
            border: '1px solid var(--s2d-border-2)',
            borderRadius: 'var(--s2d-radius-3)',
            boxShadow: 'var(--s2d-shadow-3)',
            zIndex: 'var(--s2d-z-modal)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <header
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px',
              borderBottom: '1px solid var(--s2d-border-1)',
            }}
          >
            <Dialog.Title
              style={{
                margin: 0,
                fontSize: 'var(--s2d-fs-lg)',
                fontWeight: 'var(--s2d-fw-bold)',
              }}
            >
              Keyboard Shortcuts
            </Dialog.Title>
            <Dialog.Close asChild>
              <button
                aria-label="Close"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 24,
                  height: 24,
                  color: 'var(--s2d-text-2)',
                }}
              >
                <X size={14} />
              </button>
            </Dialog.Close>
          </header>

          <div style={{ padding: 16, overflow: 'auto' }}>
            {groups.length === 0 && (
              <div style={{ color: 'var(--s2d-text-3)' }}>
                No registered hotkeys yet.
              </div>
            )}
            {groups.map((g) => (
              <section key={g.context} style={{ marginBottom: 18 }}>
                <h3
                  style={{
                    margin: '0 0 8px',
                    fontSize: 'var(--s2d-fs-sm)',
                    color: 'var(--s2d-text-3)',
                    textTransform: 'uppercase',
                    letterSpacing: 0.4,
                  }}
                >
                  {g.context}
                </h3>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                  {g.bindings.map((b, idx) => (
                    <li
                      key={`${b.normalized}-${idx}`}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '6px 0',
                        borderBottom: '1px solid var(--s2d-border-1)',
                      }}
                    >
                      <span style={{ color: 'var(--s2d-text-2)' }}>
                        {b.description}
                      </span>
                      <kbd
                        style={{
                          fontFamily: 'var(--s2d-font-mono)',
                          fontSize: 'var(--s2d-fs-sm)',
                          background: 'var(--s2d-bg-3)',
                          border: '1px solid var(--s2d-border-2)',
                          borderRadius: 'var(--s2d-radius-1)',
                          padding: '2px 6px',
                          color: 'var(--s2d-text-1)',
                        }}
                      >
                        {prettyKey(b.key)}
                      </kbd>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
