import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary, ThemeProvider } from '@s2d/editor-ui';
import { DocumentProvider } from './adapters/DocumentContext';
import { getAdapterSingleton } from './adapters/singleton';
import { installAutoRemeshHook } from './adapters/autoRemeshHook';
import { installPlaybackController } from './playback/playbackController';
import { dispatchAnimationEvents } from './playback/eventDispatcher';
import { setPlayhead as _setPlayhead, getPlayhead as _getPlayhead } from './playback/playheadStore';
import {
  setActiveCollectionId as _setActiveCollectionId,
  getActiveCollectionId as _getActiveCollectionId,
} from './adapters/activeCollection';
import { App } from './App';
import { installLogBuffer } from './render/logBuffer';
import './styles/global.css';

// Tee console.log/info/warn into a ring buffer so the "Dump Logs" TopBar
// button can copy the structured `[s2d:xxx]` lines for diffing against mmp.
installLogBuffer();

// Test seam: expose minimal playhead + active-collection hooks on
// `window` so the E2E suite can drive timeline state without
// recreating UI-level scrubber / outliner geometry. Production code
// never reads these.
declare global {
  interface Window {
    __s2d_setPlayhead?: (t: number) => void;
    __s2d_getPlayhead?: () => number;
    __s2d_setActiveCollectionId?: (id: string | null) => void;
    __s2d_getActiveCollectionId?: () => string | null;
    __s2d_listCollectionIds?: () => string[];
    __s2d_getCollectionVisible?: (id: string) => boolean | null;
    __s2d_setCollectionVisible?: (id: string, visible: boolean) => void;
    /**
     * Test seam: direct handle to the App's adapter singleton. Used by
     * E2E tests to dispatch commands into the SAME store the editor
     * renders from — otherwise Vite HMR can return a different module
     * instance with its own (empty) store.
     */
    __s2d_adapter?: ReturnType<typeof getAdapterSingleton>;
  }
}
window.__s2d_adapter = getAdapterSingleton();
window.__s2d_setPlayhead = _setPlayhead;
window.__s2d_getPlayhead = _getPlayhead;
window.__s2d_setActiveCollectionId = _setActiveCollectionId;
window.__s2d_getActiveCollectionId = _getActiveCollectionId;
window.__s2d_listCollectionIds = () => Object.keys(getAdapterSingleton().store.getState().collections);
window.__s2d_getCollectionVisible = (id) => {
  const c = getAdapterSingleton().store.getState().collections[id];
  return c ? c.visible : null;
};
window.__s2d_setCollectionVisible = (id, visible) => {
  // dynamic import keeps this out of the editor's command surface but lets
  // tests flip visibility deterministically.
  void import('@s2d/document').then(({ setCollectionVisible }) => {
    getAdapterSingleton().store.dispatch(setCollectionVisible({ id, visible }));
  });
};

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root');

// Wire automatic re-weighting on every bone mutation. The hook is a plain
// store subscription, so it doesn't care that DocumentProvider hasn't
// mounted yet — installing here (the only entry point) keeps it idempotent.
installAutoRemeshHook(getAdapterSingleton().store);

// Install the editor-global playback controller. The top-bar Play menu,
// Space hotkey and Timeline transport all route their play/pause/stop
// commands through this — it's the single thing that advances the
// playhead store consumed by the SkinnedRenderer.
installPlaybackController({
  getDocument: () => getAdapterSingleton().store.getState(),
  onTick: (prev, current) => {
    dispatchAnimationEvents(
      getAdapterSingleton().store.getState(),
      prev,
      current,
    );
  },
});

// NOTE: StrictMode is intentionally OFF.
//
// StrictMode double-mounts every component in dev, which means the Viewport's
// renderer-init effect runs mount → cleanup (destroys WebGPU device) → mount
// again. Once the device is destroyed, the canvas's `getContext('webgpu')`
// returns a context tied to the dead device and re-init produces a black
// canvas with no clear color or draws. Disabling StrictMode is the standard
// workaround for WebGPU/WebGL apps in React 18+/19 dev mode.
createRoot(container).render(
  <ThemeProvider defaultTheme="dark" defaultDensity="comfortable">
    <ErrorBoundary>
      <DocumentProvider>
        <App />
      </DocumentProvider>
    </ErrorBoundary>
  </ThemeProvider>,
);
