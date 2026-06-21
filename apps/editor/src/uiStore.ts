/**
 * Editor-local UI store for view-overlay toggles.
 *
 * The shared `@s2d/editor-ui` package owns workspace-level UI state (panel
 * visibility, active tool, selection, …). State that's specific to the
 * editor app — e.g. overlay toggles that wouldn't make sense for downstream
 * embedders of editor-ui — lives here so this app can ship features without
 * coupling other packages to them.
 *
 * Currently:
 *   - `showMeshWireframe`: draw a wireframe overlay on top of the textured
 *     skinned mesh so users see triangle edges while placing bones.
 *
 * Mirrors the small API surface of a zustand store (`getState`,
 * `setState`, `subscribe`, plus a `useEditorUIStore` selector hook) without
 * pulling in another runtime dep. State is persisted to `localStorage` so
 * the user's preference survives a reload, matching the pattern used by
 * `editor-ui`'s `useUIStore`.
 */

import { useSyncExternalStore } from 'react';

export interface EditorUIState {
  /** Render the per-mesh triangle wireframe overlay. Default on. */
  showMeshWireframe: boolean;
}

interface EditorUIActions {
  setShowMeshWireframe: (value: boolean) => void;
  toggleMeshWireframe: () => void;
}

interface EditorUIStore extends EditorUIState, EditorUIActions {}

const STORAGE_KEY = 's2d.editor.ui.store';

type Listener = () => void;

function loadPersisted(): Partial<EditorUIState> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { state?: Partial<EditorUIState> };
    return parsed.state ?? {};
  } catch {
    return {};
  }
}

function persist(state: EditorUIState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ state: { showMeshWireframe: state.showMeshWireframe } }),
    );
  } catch {
    // Quota exceeded / disabled storage — silently ignore.
  }
}

let state: EditorUIState = {
  showMeshWireframe: true,
  ...loadPersisted(),
};

const listeners = new Set<Listener>();

function setState(partial: Partial<EditorUIState>): void {
  const next: EditorUIState = { ...state, ...partial };
  if (next.showMeshWireframe === state.showMeshWireframe) return;
  state = next;
  persist(state);
  for (const fn of listeners) {
    try {
      fn();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[editorUIStore] subscriber threw:', err);
    }
  }
}

/** Zustand-shaped store handle. */
export const editorUIStore = {
  getState: (): EditorUIStore => ({
    ...state,
    setShowMeshWireframe: (value: boolean) => setState({ showMeshWireframe: value }),
    toggleMeshWireframe: () => setState({ showMeshWireframe: !state.showMeshWireframe }),
  }),
  subscribe(listener: (next: EditorUIStore) => void): () => void {
    const wrap: Listener = () => listener(editorUIStore.getState());
    listeners.add(wrap);
    return () => {
      listeners.delete(wrap);
    };
  },
};

/**
 * React hook — re-renders when the slice returned by `selector` changes
 * (referential equality). Pass `(s) => s` to subscribe to the whole store.
 */
export function useEditorUIStore<T>(selector: (s: EditorUIStore) => T): T {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => selector(editorUIStore.getState()),
    () => selector(editorUIStore.getState()),
  );
}

/** Static accessor mirroring `useEditorUIStore.getState()` from zustand. */
useEditorUIStore.getState = (): EditorUIStore => editorUIStore.getState();
useEditorUIStore.subscribe = editorUIStore.subscribe;
