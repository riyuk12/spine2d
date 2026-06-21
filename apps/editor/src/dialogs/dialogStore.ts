/**
 * Tiny dialog open/close store. Module-level so menu items, hotkeys, and
 * top-level App can all open the same dialogs without prop drilling.
 */

import { useSyncExternalStore } from 'react';

type DialogKind = 'newProject' | 'recentFiles' | null;

type Listener = () => void;

let _state: DialogKind = null;
const _listeners = new Set<Listener>();

function emit() {
  for (const l of _listeners) l();
}

export function openDialog(kind: Exclude<DialogKind, null>): void {
  _state = kind;
  emit();
}

export function closeDialog(): void {
  _state = null;
  emit();
}

export function useDialogKind(): DialogKind {
  return useSyncExternalStore(
    (cb) => {
      _listeners.add(cb);
      return () => _listeners.delete(cb);
    },
    () => _state,
    () => _state,
  );
}
