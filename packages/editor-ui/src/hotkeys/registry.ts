/**
 * Centralized hotkey registry.
 *
 * Bindings live inside named "contexts" (e.g. "global", "pose-tool"). Multiple
 * contexts can be active simultaneously. Within a context, the most recently
 * registered handler for a key wins (LIFO) — this lets transient overlays
 * shadow global bindings without losing them.
 *
 * Keys are normalized to a compact form: `["mod+", "alt+", "shift+"][key]`.
 * `mod` maps to `meta` on macOS, `ctrl` elsewhere.
 */

export type Modifier = 'mod' | 'alt' | 'shift';

export interface HotkeyDescriptor {
  key: string;
  description?: string;
  /** Allow this hotkey to fire from inside text inputs. Default: false. */
  allowInInputs?: boolean;
  /** Prevent default of the underlying KeyboardEvent. Default: true. */
  preventDefault?: boolean;
}

export interface HotkeyBinding extends HotkeyDescriptor {
  context: string;
  normalized: string;
  handler: (event: KeyboardEvent) => void;
}

export interface HotkeyUnregister {
  (): void;
}

const isMac =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');

/**
 * Convert `"Mod+K"` or `"Shift+?"` into a canonical lowercase form:
 * sorted modifier prefix, then base key.
 */
export function normalizeKey(spec: string): string {
  const parts = spec
    .split('+')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  let key = '';
  const mods = new Set<Modifier>();
  for (const p of parts) {
    if (p === 'mod' || p === 'cmd' || p === 'meta') mods.add('mod');
    else if (p === 'ctrl' || p === 'control') {
      // On non-mac platforms ctrl IS our `mod`. On macOS ctrl is a separate
      // key — but for now we treat `Ctrl+X` as identical to `Mod+X` on Mac
      // too, since we don't expose a separate `ctrl` modifier yet.
      mods.add('mod');
    } else if (p === 'alt' || p === 'option') mods.add('alt');
    else if (p === 'shift') mods.add('shift');
    else key = p;
  }
  const prefix = (['mod', 'alt', 'shift'] as Modifier[])
    .filter((m) => mods.has(m))
    .map((m) => `${m}+`)
    .join('');
  return prefix + key;
}

/** Build a normalized signature from a KeyboardEvent. */
export function eventSignature(event: KeyboardEvent): string {
  const mods: string[] = [];
  const modPressed = isMac ? event.metaKey : event.ctrlKey;
  if (modPressed) mods.push('mod+');
  if (event.altKey) mods.push('alt+');
  if (event.shiftKey) mods.push('shift+');
  let key = event.key.toLowerCase();
  if (key === ' ') key = 'space';
  if (key === 'escape') key = 'esc';
  return mods.join('') + key;
}

function isTextInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

export class HotkeyRegistry {
  private bindings: HotkeyBinding[] = [];
  private enabledContexts = new Set<string>(['global']);
  private attached = false;
  private boundHandler = (e: KeyboardEvent) => this.onKeyDown(e);

  attach(target: Document | HTMLElement = document): void {
    if (this.attached) return;
    target.addEventListener('keydown', this.boundHandler as EventListener);
    this.attached = true;
  }

  detach(target: Document | HTMLElement = document): void {
    if (!this.attached) return;
    target.removeEventListener('keydown', this.boundHandler as EventListener);
    this.attached = false;
  }

  enableContext(name: string): void {
    this.enabledContexts.add(name);
  }

  disableContext(name: string): void {
    this.enabledContexts.delete(name);
  }

  isContextEnabled(name: string): boolean {
    return this.enabledContexts.has(name);
  }

  register(
    key: string,
    handler: (event: KeyboardEvent) => void,
    options: { context?: string } & Omit<HotkeyDescriptor, 'key'> = {},
  ): HotkeyUnregister {
    const {
      context = 'global',
      description,
      allowInInputs = false,
      preventDefault = true,
    } = options;
    const normalized = normalizeKey(key);
    const binding: HotkeyBinding = {
      key,
      normalized,
      context,
      handler,
      allowInInputs,
      preventDefault,
      ...(description !== undefined ? { description } : {}),
    };
    this.bindings.push(binding);
    return () => {
      const idx = this.bindings.indexOf(binding);
      if (idx >= 0) this.bindings.splice(idx, 1);
    };
  }

  list(): readonly HotkeyBinding[] {
    return this.bindings;
  }

  private onKeyDown(event: KeyboardEvent): void {
    const sig = eventSignature(event);
    const inInput = isTextInputTarget(event.target);
    // search LIFO
    for (let i = this.bindings.length - 1; i >= 0; i--) {
      const b = this.bindings[i];
      if (!b) continue;
      if (!this.enabledContexts.has(b.context)) continue;
      if (b.normalized !== sig) continue;
      if (inInput && !b.allowInInputs) continue;
      if (b.preventDefault) event.preventDefault();
      b.handler(event);
      return;
    }
  }
}

/** Default singleton — apps may opt to make their own. */
export const hotkeys = new HotkeyRegistry();
