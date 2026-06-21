import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ChevronDown } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';

export interface MenuItem {
  id: string;
  label: string;
  hotkey?: string;
  onSelect?: () => void;
  separator?: boolean;
  disabled?: boolean;
  submenu?: MenuItem[];
}

export interface TopBarMenu {
  id: string;
  label: string;
  items: MenuItem[];
}

export interface TopBarProps {
  appName?: string;
  projectName?: string;
  menus: TopBarMenu[];
  rightSlot?: ReactNode;
}

const menuContentStyle: CSSProperties = {
  minWidth: 220,
  background: 'var(--s2d-bg-2)',
  border: '1px solid var(--s2d-border-2)',
  borderRadius: 'var(--s2d-radius-2)',
  padding: 4,
  boxShadow: 'var(--s2d-shadow-2)',
  zIndex: 'var(--s2d-z-popover)' as unknown as number,
};

const itemStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  height: 26,
  padding: '0 8px',
  borderRadius: 'var(--s2d-radius-1)',
  fontSize: 'var(--s2d-fs-md)',
  color: 'var(--s2d-text-1)',
  outline: 'none',
  cursor: 'pointer',
};

function renderItems(items: MenuItem[]): ReactNode {
  return items.map((item, idx) => {
    if (item.separator) {
      return (
        <DropdownMenu.Separator
          key={`sep-${idx}`}
          style={{
            height: 1,
            background: 'var(--s2d-border-1)',
            margin: '4px 2px',
          }}
        />
      );
    }
    if (item.submenu) {
      return (
        <DropdownMenu.Sub key={item.id}>
          <DropdownMenu.SubTrigger
            style={itemStyle}
            {...(item.disabled !== undefined ? { disabled: item.disabled } : {})}
            onPointerEnter={(e) => {
              (e.currentTarget as HTMLElement).style.background =
                'var(--s2d-bg-hover)';
            }}
            onPointerLeave={(e) => {
              (e.currentTarget as HTMLElement).style.background = 'transparent';
            }}
          >
            <span>{item.label}</span>
            <span style={{ color: 'var(--s2d-text-3)' }}>▸</span>
          </DropdownMenu.SubTrigger>
          <DropdownMenu.Portal>
            <DropdownMenu.SubContent style={menuContentStyle}>
              {renderItems(item.submenu)}
            </DropdownMenu.SubContent>
          </DropdownMenu.Portal>
        </DropdownMenu.Sub>
      );
    }
    return (
      <DropdownMenu.Item
        key={item.id}
        {...(item.disabled !== undefined ? { disabled: item.disabled } : {})}
        onSelect={() => item.onSelect?.()}
        style={{
          ...itemStyle,
          color: item.disabled
            ? 'var(--s2d-text-disabled)'
            : 'var(--s2d-text-1)',
          cursor: item.disabled ? 'not-allowed' : 'pointer',
        }}
        onPointerEnter={(e) => {
          if (!item.disabled)
            (e.currentTarget as HTMLElement).style.background =
              'var(--s2d-bg-hover)';
        }}
        onPointerLeave={(e) => {
          (e.currentTarget as HTMLElement).style.background = 'transparent';
        }}
      >
        <span>{item.label}</span>
        {item.hotkey && (
          <kbd
            style={{
              fontFamily: 'var(--s2d-font-mono)',
              fontSize: 'var(--s2d-fs-xs)',
              color: 'var(--s2d-text-3)',
            }}
          >
            {item.hotkey}
          </kbd>
        )}
      </DropdownMenu.Item>
    );
  });
}

export function TopBar({
  appName = 'spine2d',
  projectName,
  menus,
  rightSlot,
}: TopBarProps): JSX.Element {
  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        height: 'var(--s2d-topbar-h)',
        background: 'var(--s2d-bg-1)',
        borderBottom: '1px solid var(--s2d-border-1)',
        padding: '0 8px',
        gap: 8,
        flex: '0 0 auto',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          paddingRight: 8,
          borderRight: '1px solid var(--s2d-border-1)',
          fontWeight: 'var(--s2d-fw-bold)',
          fontSize: 'var(--s2d-fs-md)',
          color: 'var(--s2d-text-1)',
          letterSpacing: 0.2,
        }}
      >
        <span style={{ color: 'var(--s2d-accent)' }}>◆</span>
        {appName}
      </div>

      <nav style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        {menus.map((menu) => (
          <DropdownMenu.Root key={menu.id}>
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 2,
                  height: 26,
                  padding: '0 8px',
                  borderRadius: 'var(--s2d-radius-1)',
                  color: 'var(--s2d-text-2)',
                  fontSize: 'var(--s2d-fs-md)',
                }}
                onPointerEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.background =
                    'var(--s2d-bg-hover)';
                  (e.currentTarget as HTMLElement).style.color =
                    'var(--s2d-text-1)';
                }}
                onPointerLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.background =
                    'transparent';
                  (e.currentTarget as HTMLElement).style.color =
                    'var(--s2d-text-2)';
                }}
              >
                {menu.label}
              </button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                sideOffset={4}
                align="start"
                style={menuContentStyle}
              >
                {renderItems(menu.items)}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        ))}
      </nav>

      <div style={{ flex: 1 }} />

      {projectName && (
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            fontSize: 'var(--s2d-fs-md)',
            color: 'var(--s2d-text-2)',
          }}
        >
          <span>{projectName}</span>
          <ChevronDown size={12} />
        </div>
      )}

      {rightSlot && (
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {rightSlot}
        </div>
      )}
    </header>
  );
}
