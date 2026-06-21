/**
 * ErrorBoundary — catches render-time errors in a subtree and shows a
 * minimal recovery UI.
 *
 * Class-based because React's error-boundary API still requires
 * `componentDidCatch` / `getDerivedStateFromError`. The fallback exposes
 * two affordances:
 *   - "Reset" calls the supplied `onReset` (or just clears the error if
 *     no callback was provided) so the subtree re-renders cleanly.
 *   - "Reload" calls `window.location.reload()` as a hard escape hatch.
 *
 * This component intentionally does not wrap the Shell itself — the
 * editor app decides where in its tree boundaries belong.
 */

import { Component, type ErrorInfo, type ReactNode } from 'react';

export interface ErrorBoundaryProps {
  /** Subtree to protect. */
  children: ReactNode;
  /** Invoked by the "Reset" button before the boundary clears its error state. */
  onReset?: () => void;
  /** Optional custom fallback. If provided, replaces the default red banner. */
  fallback?: (error: Error, reset: () => void) => ReactNode;
  /** Optional hook for telemetry/logging in addition to console.error. */
  onError?: (error: Error, info: ErrorInfo) => void;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Always log to console with the React component stack for debugging.
    // eslint-disable-next-line no-console
    console.error(
      '[s2d/editor-ui] ErrorBoundary caught error:',
      error,
      '\nComponent stack:',
      info.componentStack,
    );
    this.props.onError?.(error, info);
  }

  private readonly reset = (): void => {
    this.props.onReset?.();
    this.setState({ error: null });
  };

  private readonly reload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    if (this.props.fallback) {
      return this.props.fallback(error, this.reset);
    }

    return (
      <div
        role="alert"
        aria-live="assertive"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--s2d-space-5, 12px)',
          padding: 'var(--s2d-space-7, 20px)',
          minHeight: '100%',
          background: 'var(--s2d-bg-0, #1a0c0c)',
          color: 'var(--s2d-text-1, #fff)',
          fontFamily: 'var(--s2d-font-sans, system-ui, sans-serif)',
          fontSize: 'var(--s2d-fs-md, 12px)',
          lineHeight: 'var(--s2d-lh-normal, 1.45)',
        }}
      >
        <div
          style={{
            background: 'var(--s2d-error, #f87171)',
            color: '#fff',
            padding:
              'var(--s2d-space-3, 6px) var(--s2d-space-5, 12px)',
            borderRadius: 'var(--s2d-radius-2, 5px)',
            fontWeight: 600,
            letterSpacing: 0.2,
          }}
        >
          Something went wrong while rendering the editor.
        </div>
        <pre
          style={{
            margin: 0,
            padding: 'var(--s2d-space-5, 12px)',
            background: 'var(--s2d-bg-2, #1c1f26)',
            border:
              '1px solid var(--s2d-border-2, #2e3340)',
            borderRadius: 'var(--s2d-radius-2, 5px)',
            color: 'var(--s2d-text-2, #a8aebc)',
            fontFamily: 'var(--s2d-font-mono, monospace)',
            fontSize: 'var(--s2d-fs-sm, 11px)',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            maxHeight: 240,
            overflow: 'auto',
          }}
        >
          {error.name}: {error.message}
        </pre>
        <div style={{ display: 'flex', gap: 'var(--s2d-space-3, 6px)' }}>
          <button
            type="button"
            onClick={this.reset}
            style={{
              padding:
                'var(--s2d-space-3, 6px) var(--s2d-space-6, 16px)',
              background: 'var(--s2d-accent, #6e7bff)',
              color: '#fff',
              border: 0,
              borderRadius: 'var(--s2d-radius-2, 5px)',
              cursor: 'pointer',
              fontWeight: 500,
            }}
          >
            Reset
          </button>
          <button
            type="button"
            onClick={this.reload}
            style={{
              padding:
                'var(--s2d-space-3, 6px) var(--s2d-space-6, 16px)',
              background: 'transparent',
              color: 'var(--s2d-text-1, #fff)',
              border:
                '1px solid var(--s2d-border-strong, #3a4051)',
              borderRadius: 'var(--s2d-radius-2, 5px)',
              cursor: 'pointer',
              fontWeight: 500,
            }}
          >
            Reload
          </button>
        </div>
      </div>
    );
  }
}
