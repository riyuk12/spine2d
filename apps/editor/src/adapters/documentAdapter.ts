import {
  DocumentStore,
  SelectionStore,
  createDocument,
} from '@s2d/document';

import { IndexedDBPersistence } from '@s2d/document/persistence/indexeddb.js';
import { saveToFile, openFromFile } from '@s2d/document/persistence/file-system.js';
import { getPlaybackController } from '../playback/playbackController';
import { setPlayhead } from '../playback/playheadStore';

export interface DocumentAdapter {
  newProject(opts: { width: number; height: number; fps: number }): Promise<void>;
  open(): Promise<void>;
  save(): Promise<void>;
  saveAs(): Promise<void>;
  importFile(): Promise<void>;
  exportProject(): Promise<void>;
  undo(): void;
  redo(): void;
  cut(): void;
  copy(): void;
  paste(): void;
}

export interface AdapterContext {
  store: DocumentStore;
  selection: SelectionStore;
  persistence: IndexedDBPersistence;
  adapter: DocumentAdapter;
}

export function createAdapterContext(): AdapterContext {
  const initialDoc = createDocument({
    name: 'Untitled',
    canvasWidth: 1920,
    canvasHeight: 1080,
    fps: 60,
  });

  const store = new DocumentStore(initialDoc);
  const selection = new SelectionStore();
  const persistence = new IndexedDBPersistence();

  // autosave every 5s when dirty
  try {
    persistence.bind(store, initialDoc.id);
  } catch (e) {
    console.warn('[adapter] persistence.bind failed (likely no IndexedDB in test env)', e);
  }

  const adapter: DocumentAdapter = {
    async newProject(opts) {
      const doc = createDocument({
        name: 'Untitled',
        canvasWidth: opts.width,
        canvasHeight: opts.height,
        fps: opts.fps,
      });
      store.replace(doc);
      selection.clear();
    },

    async open() {
      try {
        const doc = await openFromFile();
        if (doc) {
          store.replace(doc);
          selection.clear();
        }
      } catch (e) {
        console.error('[adapter] open failed', e);
      }
    },

    async save() {
      try {
        const doc = store.getState();
        await saveToFile(doc, { suggestedName: `${doc.meta.name}.s2dproj` });
        store.markClean();
      } catch (e) {
        console.error('[adapter] save failed', e);
      }
    },

    async saveAs() {
      // For now identical to save; future: force-prompt for new filename
      await adapter.save();
    },

    async importFile() {
      const { openAssetPicker } = await import('./assetAdapter');
      const result = await openAssetPicker();
      console.info('[adapter] importFile result', result);
    },

    async exportProject() {
      // Future: invoke @s2d/export pipeline
      console.info('[adapter] exportProject — not yet wired to @s2d/export');
    },

    undo() {
      store.undo();
    },
    redo() {
      store.redo();
    },
    cut() {
      console.info('[adapter] cut — TODO');
    },
    copy() {
      console.info('[adapter] copy — TODO');
    },
    paste() {
      console.info('[adapter] paste — TODO');
    },
  };

  return { store, selection, persistence, adapter };
}

export interface PlaybackAdapter {
  play(): void;
  pause(): void;
  stop(): void;
  toFirstFrame(): void;
  toLastFrame(): void;
}

export function createPlaybackAdapter(): PlaybackAdapter {
  // Routes through the editor-wide PlaybackController if one has been
  // installed (see main.tsx → installPlaybackController). Falls back to a
  // log-only no-op so tests / Storybook-like harnesses that don't install
  // the controller still get audit-friendly output.
  return {
    play() {
      const c = getPlaybackController();
      if (c) c.play();
      else console.info('[playback] play (no controller)');
    },
    pause() {
      const c = getPlaybackController();
      if (c) c.pause();
      else console.info('[playback] pause (no controller)');
    },
    stop() {
      const c = getPlaybackController();
      if (c) c.stop();
      else console.info('[playback] stop (no controller)');
    },
    toFirstFrame() {
      const c = getPlaybackController();
      if (c) {
        c.pause();
        setPlayhead(0);
      }
    },
    toLastFrame() {
      const c = getPlaybackController();
      if (!c) return;
      c.pause();
      setPlayhead(c.loopDuration());
    },
  };
}
