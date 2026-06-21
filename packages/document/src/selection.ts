/**
 * SelectionStore — ephemeral, outside the undoable document.
 *
 * Tools may opt into undoable selection by snapshotting selection inside
 * a command's payload; by default, navigation doesn't pollute history.
 */

import type { Id } from './types.js';

export type SelectionKind = 'bone' | 'slot' | 'mesh' | 'vertex' | 'keyframe' | 'state' | 'asset';

export interface SelectionItem {
  kind: SelectionKind;
  /** Owning entity ID — bone ID, slot ID, etc. For vertex/keyframe, the parent's ID. */
  id: Id;
  /** Sub-index for compound selections (e.g. vertex index inside a mesh). */
  subId?: string | number;
}

function itemKey(item: SelectionItem): string {
  return `${item.kind}:${item.id}${item.subId !== undefined ? `:${item.subId}` : ''}`;
}

export interface SelectionSnapshot {
  primary: SelectionItem | null;
  secondary: ReadonlyArray<SelectionItem>;
}

export type SelectionSubscriber = (snap: SelectionSnapshot) => void;
export type Unsubscribe = () => void;

export class SelectionStore {
  private primary: SelectionItem | null = null;
  private secondary = new Map<string, SelectionItem>();
  private readonly subscribers = new Set<SelectionSubscriber>();

  /** Read-only snapshot. */
  getState(): SelectionSnapshot {
    return {
      primary: this.primary,
      secondary: Array.from(this.secondary.values()),
    };
  }

  /** All selected items (primary first when present). */
  all(): SelectionItem[] {
    const out: SelectionItem[] = [];
    if (this.primary) out.push(this.primary);
    for (const v of this.secondary.values()) out.push(v);
    return out;
  }

  /** Items of a particular kind only. */
  byKind(kind: SelectionKind): SelectionItem[] {
    return this.all().filter((i) => i.kind === kind);
  }

  subscribe(fn: SelectionSubscriber): Unsubscribe {
    this.subscribers.add(fn);
    return () => {
      this.subscribers.delete(fn);
    };
  }

  /** Replace selection with a single primary item. */
  selectOne(item: SelectionItem | null): void {
    this.primary = item;
    this.secondary.clear();
    this.emit();
  }

  /** Add an item to the secondary set (or promote to primary if none). */
  add(item: SelectionItem): void {
    const key = itemKey(item);
    if (!this.primary) {
      this.primary = item;
    } else if (itemKey(this.primary) !== key) {
      this.secondary.set(key, item);
    }
    this.emit();
  }

  /** Remove a specific item; if it was primary, promote a secondary. */
  remove(item: SelectionItem): void {
    const key = itemKey(item);
    if (this.primary && itemKey(this.primary) === key) {
      const first = this.secondary.values().next().value as SelectionItem | undefined;
      this.primary = first ?? null;
      if (first) this.secondary.delete(itemKey(first));
    } else {
      this.secondary.delete(key);
    }
    this.emit();
  }

  /** Toggle inclusion. */
  toggle(item: SelectionItem): void {
    if (this.has(item)) this.remove(item);
    else this.add(item);
  }

  /** Replace the whole selection in one shot. */
  setAll(items: SelectionItem[]): void {
    this.primary = items[0] ?? null;
    this.secondary.clear();
    for (let i = 1; i < items.length; i++) {
      const it = items[i];
      if (it) this.secondary.set(itemKey(it), it);
    }
    this.emit();
  }

  clear(): void {
    if (!this.primary && this.secondary.size === 0) return;
    this.primary = null;
    this.secondary.clear();
    this.emit();
  }

  has(item: SelectionItem): boolean {
    const key = itemKey(item);
    if (this.primary && itemKey(this.primary) === key) return true;
    return this.secondary.has(key);
  }

  isEmpty(): boolean {
    return this.primary === null && this.secondary.size === 0;
  }

  private emit(): void {
    const snap = this.getState();
    for (const fn of this.subscribers) {
      try {
        fn(snap);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('[SelectionStore] subscriber threw:', err);
      }
    }
  }
}
