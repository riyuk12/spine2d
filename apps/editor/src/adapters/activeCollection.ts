/**
 * Active-collection state — which CollectionDoc is the user "in"?
 *
 * Selection (a primary bone/slot/mesh/etc.) is owned by SelectionStore.
 * But many editor views (dope sheet, keyframe target, viewport gizmo
 * origin) need to know the *collection* that's currently being worked
 * on, independent of whether a leaf is selected. We track that here.
 *
 * Lives outside the undoable document so undo/redo doesn't reset it.
 */

import { useSyncExternalStore } from 'react';
import type { Document, Id, SelectionItem } from '@s2d/document';

type Listener = () => void;

let current: Id | null = null;
const listeners = new Set<Listener>();

export function getActiveCollectionId(): Id | null {
  return current;
}

export function setActiveCollectionId(id: Id | null): void {
  if (current === id) return;
  current = id;
  for (const fn of listeners) {
    try {
      fn();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[activeCollection] subscriber threw:', err);
    }
  }
}

export function subscribeActiveCollection(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** React hook — re-renders when the active collection changes. */
export function useActiveCollectionId(): Id | null {
  return useSyncExternalStore(
    (cb) => subscribeActiveCollection(cb),
    () => current,
    () => current,
  );
}

/**
 * Given the current primary selection, walk the document to find the
 * owning collection ID. Returns null when no collection can be
 * determined (e.g. selection points at an asset / state machine node).
 */
export function resolveCollectionFromSelection(
  doc: Document,
  selection: SelectionItem | null,
): Id | null {
  if (!selection) return null;
  switch (selection.kind) {
    case 'bone': {
      const bone = doc.skeleton.bones[selection.id];
      return bone ? bone.collectionId : null;
    }
    case 'slot': {
      const slot = doc.slots[selection.id];
      return slot ? slot.collectionId : null;
    }
    case 'mesh': {
      const mesh = doc.meshes[selection.id];
      return mesh ? mesh.collectionId : null;
    }
    default:
      return null;
  }
}

// --- test seam --------------------------------------------------------------
/** @internal — reset module state for unit tests. */
export function __resetActiveCollectionForTests(): void {
  current = null;
  listeners.clear();
}
