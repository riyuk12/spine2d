import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import clsx from 'clsx';

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tooltip?: ReactNode;
  hotkey?: string;
  active?: boolean;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'ghost' | 'solid';
}

const SIZE_MAP = { sm: 22, md: 28, lg: 36 } as const;

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      tooltip,
      hotkey,
      active,
      size = 'md',
      variant = 'ghost',
      className,
      style,
      children,
      ...rest
    },
    ref,
  ) {
    const dim = SIZE_MAP[size];
    const button = (
      <button
        ref={ref}
        type="button"
        data-active={active ? '' : undefined}
        className={clsx('s2d-icon-btn', className)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: dim,
          height: dim,
          borderRadius: 'var(--s2d-radius-2)',
          color: active ? 'var(--s2d-accent-text)' : 'var(--s2d-text-2)',
          background: active
            ? 'var(--s2d-accent-bg)'
            : variant === 'solid'
              ? 'var(--s2d-bg-2)'
              : 'transparent',
          transition: 'background var(--s2d-dur-quick) var(--s2d-ease-out), color var(--s2d-dur-quick) var(--s2d-ease-out)',
          ...style,
        }}
        onMouseEnter={(e) => {
          if (!active) {
            (e.currentTarget as HTMLElement).style.background =
              'var(--s2d-bg-hover)';
            (e.currentTarget as HTMLElement).style.color = 'var(--s2d-text-1)';
          }
          rest.onMouseEnter?.(e);
        }}
        onMouseLeave={(e) => {
          if (!active) {
            (e.currentTarget as HTMLElement).style.background =
              variant === 'solid' ? 'var(--s2d-bg-2)' : 'transparent';
            (e.currentTarget as HTMLElement).style.color = 'var(--s2d-text-2)';
          }
          rest.onMouseLeave?.(e);
        }}
        {...rest}
      >
        {children}
      </button>
    );

    if (!tooltip) return button;

    return (
      <Tooltip.Root delayDuration={300}>
        <Tooltip.Trigger asChild>{button}</Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            sideOffset={6}
            style={{
              background: 'var(--s2d-bg-3)',
              color: 'var(--s2d-text-1)',
              border: '1px solid var(--s2d-border-2)',
              borderRadius: 'var(--s2d-radius-2)',
              padding: '4px 8px',
              fontSize: 'var(--s2d-fs-sm)',
              boxShadow: 'var(--s2d-shadow-2)',
              zIndex: 'var(--s2d-z-tooltip)' as unknown as number,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span>{tooltip}</span>
            {hotkey && (
              <kbd
                style={{
                  fontFamily: 'var(--s2d-font-mono)',
                  fontSize: 'var(--s2d-fs-xs)',
                  color: 'var(--s2d-text-3)',
                  background: 'var(--s2d-bg-1)',
                  border: '1px solid var(--s2d-border-1)',
                  borderRadius: 'var(--s2d-radius-1)',
                  padding: '1px 4px',
                }}
              >
                {hotkey}
              </kbd>
            )}
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    );
  },
);
