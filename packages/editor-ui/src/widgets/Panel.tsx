import type { ReactNode } from 'react';
import clsx from 'clsx';

export interface PanelProps {
  title?: ReactNode;
  toolbar?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Render with no internal padding. */
  flush?: boolean;
}

/**
 * Generic chrome for a dockable panel. Renders title + toolbar header,
 * scrolling content body.
 */
export function Panel({
  title,
  toolbar,
  children,
  className,
  flush,
}: PanelProps): JSX.Element {
  return (
    <section
      className={clsx('s2d-panel', className)}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        background: 'var(--s2d-bg-1)',
        color: 'var(--s2d-text-1)',
        border: '1px solid var(--s2d-border-1)',
        overflow: 'hidden',
      }}
    >
      {(title || toolbar) && (
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '4px 8px',
            height: 28,
            borderBottom: '1px solid var(--s2d-border-1)',
            background: 'var(--s2d-bg-2)',
            flex: '0 0 auto',
          }}
        >
          <div
            style={{
              fontSize: 'var(--s2d-fs-sm)',
              fontWeight: 'var(--s2d-fw-medium)',
              color: 'var(--s2d-text-2)',
              textTransform: 'uppercase',
              letterSpacing: 0.4,
            }}
          >
            {title}
          </div>
          {toolbar && (
            <div style={{ display: 'inline-flex', gap: 2 }}>{toolbar}</div>
          )}
        </header>
      )}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          padding: flush ? 0 : 8,
        }}
      >
        {children}
      </div>
    </section>
  );
}

export function EmptyHint({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}): JSX.Element {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100%',
        padding: 24,
        textAlign: 'center',
        color: 'var(--s2d-text-3)',
      }}
    >
      <div
        style={{
          fontSize: 'var(--s2d-fs-md)',
          color: 'var(--s2d-text-2)',
          marginBottom: 4,
          fontWeight: 'var(--s2d-fw-medium)',
        }}
      >
        {title}
      </div>
      {children && (
        <div style={{ fontSize: 'var(--s2d-fs-sm)' }}>{children}</div>
      )}
    </div>
  );
}
