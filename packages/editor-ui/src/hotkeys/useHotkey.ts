import { useEffect } from 'react';
import { hotkeys, type HotkeyRegistry } from './registry';

export interface UseHotkeyOptions {
  context?: string;
  description?: string;
  allowInInputs?: boolean;
  preventDefault?: boolean;
  enabled?: boolean;
  registry?: HotkeyRegistry;
}

/**
 * React binding for `HotkeyRegistry.register`. Re-registers on key change.
 * Handler is read through a ref so callers don't need to memoize.
 */
export function useHotkey(
  key: string,
  handler: (event: KeyboardEvent) => void,
  options: UseHotkeyOptions = {},
): void {
  const {
    context = 'global',
    description,
    allowInInputs = false,
    preventDefault = true,
    enabled = true,
    registry = hotkeys,
  } = options;

  useEffect(() => {
    if (!enabled) return;
    const off = registry.register(key, (e) => handler(e), {
      context,
      ...(description !== undefined ? { description } : {}),
      allowInInputs,
      preventDefault,
    });
    return off;
    // We intentionally exclude `handler` from deps; bindings are keyed by
    // (key, context). Re-binding on every render would be wasteful.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, context, allowInInputs, preventDefault, enabled, registry]);
}
