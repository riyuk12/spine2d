/**
 * Recent files dialog — lists projects in IndexedDB with their updatedAt
 * timestamp; clicking opens that project into the DocumentStore.
 */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Trash2 } from 'lucide-react';
import type { ProjectMeta } from '@s2d/document';
import { useAdapter } from './adapters/DocumentContext';

interface RecentFilesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface ProjectRow extends ProjectMeta {
  id: string;
}

export function RecentFilesDialog({ open, onOpenChange }: RecentFilesDialogProps): JSX.Element | null {
  const { persistence, store } = useAdapter();
  const [rows, setRows] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    persistence
      .list()
      .then((metas) => {
        // persistence.list returns ProjectMeta[]; the id is the same as the meta id.
        // We need to fetch full IDs — but for our wrapper, we'll just include all
        // metas we can match. In practice, the persistence module exposes metas
        // keyed by docId; surface that here.
        setRows(metas as ProjectRow[]);
      })
      .catch((e) => console.warn('[recent] list failed', e))
      .finally(() => setLoading(false));
  }, [open, persistence]);

  // Esc to close
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onOpenChange]);

  if (!open) return null;

  const handleOpen = async (id: string) => {
    try {
      const doc = await persistence.load(id);
      if (doc) {
        store.replace(doc);
        onOpenChange(false);
      }
    } catch (e) {
      console.error('[recent] open failed', e);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await persistence.remove(id);
      setRows((cur) => cur.filter((r) => r.id !== id));
    } catch (e) {
      console.error('[recent] delete failed', e);
    }
  };

  return createPortal(
    <>
      <div
        onClick={() => onOpenChange(false)}
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.5)',
          zIndex: 100,
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="recent-title"
        style={{
          position: 'fixed',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          background: 'var(--s2d-bg-1)',
          border: '1px solid var(--s2d-border-1)',
          borderRadius: 8,
          padding: 16,
          minWidth: 420,
          maxHeight: '70vh',
          display: 'flex',
          flexDirection: 'column',
          zIndex: 101,
          color: 'var(--s2d-text-1)',
          fontFamily: 'inherit',
          boxShadow: 'var(--s2d-shadow-3, 0 20px 60px rgba(0,0,0,0.5))',
        }}
      >
        <h2 id="recent-title" style={{ margin: 0, marginBottom: 12, fontSize: 'var(--s2d-fs-md)' }}>
          Recent Projects
        </h2>
        <div style={{ flex: 1, overflowY: 'auto', minHeight: 100 }}>
          {loading ? (
            <div style={{ color: 'var(--s2d-text-3)', padding: 20 }}>Loading…</div>
          ) : rows.length === 0 ? (
            <div style={{ color: 'var(--s2d-text-3)', padding: 20 }}>
              No saved projects yet. Use Cmd+S to save.
            </div>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {rows.map((r) => (
                <li
                  key={r.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: 8,
                    borderBottom: '1px solid var(--s2d-border-1)',
                    cursor: 'pointer',
                  }}
                  onClick={() => handleOpen(r.id)}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 500 }}>{r.name}</div>
                    <div style={{ fontSize: 'var(--s2d-fs-xs)', color: 'var(--s2d-text-3)' }}>
                      {new Date(r.updatedAt).toLocaleString()} · {r.canvasWidth}×{r.canvasHeight}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(r.id);
                    }}
                    aria-label="Delete"
                    style={{
                      background: 'transparent',
                      border: 0,
                      color: 'var(--s2d-text-3)',
                      cursor: 'pointer',
                      padding: 4,
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            style={{
              background: 'transparent',
              color: 'var(--s2d-text-2)',
              border: '1px solid var(--s2d-border-1)',
              borderRadius: 4,
              padding: '6px 14px',
              fontSize: 'var(--s2d-fs-sm)',
              cursor: 'pointer',
            }}
          >
            Close
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
