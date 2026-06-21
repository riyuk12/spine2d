import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export type ToolId =
  | 'select'
  | 'bone'
  | 'mesh'
  | 'weight'
  | 'pose'
  | 'ik'
  | 'pan'
  | 'knife';

export interface ToolDef {
  id: ToolId;
  label: string;
  hotkey: string;
}

export const TOOLS: readonly ToolDef[] = [
  { id: 'select', label: 'Select', hotkey: 'V' },
  { id: 'bone', label: 'Bone', hotkey: 'B' },
  { id: 'mesh', label: 'Mesh', hotkey: 'M' },
  { id: 'weight', label: 'Weight', hotkey: 'W' },
  { id: 'pose', label: 'Pose', hotkey: 'P' },
  { id: 'ik', label: 'IK', hotkey: 'I' },
  { id: 'pan', label: 'Pan', hotkey: 'H' },
] as const;

export type SelectionKind =
  | 'none'
  | 'bone'
  | 'slot'
  | 'mesh'
  | 'animation'
  | 'state'
  | 'asset';

export interface Selection {
  kind: SelectionKind;
  id: string | null;
  /** Optional human-readable label, for inspector display. */
  label?: string;
}

export type PanelId =
  | 'hierarchy'
  | 'inspector'
  | 'assets'
  | 'timeline'
  | 'atlas'
  | 'stateMachine'
  | 'perfHud';

export interface PanelVisibility {
  hierarchy: boolean;
  inspector: boolean;
  assets: boolean;
  timeline: boolean;
  atlas: boolean;
  stateMachine: boolean;
  perfHud: boolean;
}

export interface PanelLayout {
  leftSize: number;
  rightSize: number;
  bottomSize: number;
}

export interface ViewportTelemetry {
  zoom: number;
  fps: number;
  cursorX: number;
  cursorY: number;
  drawCalls: number;
  vertexCount: number;
  /** A short editor state string, e.g. "Idle", "Dragging", "Painting". */
  state: string;
}

export interface UIState {
  activeTool: ToolId;
  selection: Selection;
  panels: PanelVisibility;
  layout: PanelLayout;
  telemetry: ViewportTelemetry;
  cheatsheetOpen: boolean;
  commandPaletteOpen: boolean;

  setActiveTool: (t: ToolId) => void;
  setSelection: (s: Selection) => void;
  togglePanel: (p: PanelId) => void;
  setPanel: (p: PanelId, visible: boolean) => void;
  setLayout: (l: Partial<PanelLayout>) => void;
  setTelemetry: (t: Partial<ViewportTelemetry>) => void;
  openCheatsheet: () => void;
  closeCheatsheet: () => void;
  toggleCheatsheet: () => void;
  openCommandPalette: () => void;
  closeCommandPalette: () => void;
  toggleCommandPalette: () => void;
}

const DEFAULT_LAYOUT: PanelLayout = {
  leftSize: 16,
  rightSize: 22,
  bottomSize: 28,
};

const DEFAULT_PANELS: PanelVisibility = {
  hierarchy: true,
  inspector: true,
  assets: true,
  timeline: true,
  atlas: false,
  stateMachine: false,
  perfHud: false,
};

const DEFAULT_TELEMETRY: ViewportTelemetry = {
  zoom: 1,
  fps: 60,
  cursorX: 0,
  cursorY: 0,
  drawCalls: 0,
  vertexCount: 0,
  state: 'Idle',
};

export const useUIStore = create<UIState>()(
  persist(
    (set) => ({
      activeTool: 'select',
      selection: { kind: 'none', id: null },
      panels: DEFAULT_PANELS,
      layout: DEFAULT_LAYOUT,
      telemetry: DEFAULT_TELEMETRY,
      cheatsheetOpen: false,
      commandPaletteOpen: false,

      setActiveTool: (t) => set({ activeTool: t }),
      setSelection: (s) => set({ selection: s }),
      togglePanel: (p) =>
        set((state) => ({
          panels: { ...state.panels, [p]: !state.panels[p] },
        })),
      setPanel: (p, visible) =>
        set((state) => ({ panels: { ...state.panels, [p]: visible } })),
      setLayout: (l) =>
        set((state) => ({ layout: { ...state.layout, ...l } })),
      setTelemetry: (t) =>
        set((state) => ({ telemetry: { ...state.telemetry, ...t } })),
      openCheatsheet: () => set({ cheatsheetOpen: true }),
      closeCheatsheet: () => set({ cheatsheetOpen: false }),
      toggleCheatsheet: () =>
        set((state) => ({ cheatsheetOpen: !state.cheatsheetOpen })),
      openCommandPalette: () => set({ commandPaletteOpen: true }),
      closeCommandPalette: () => set({ commandPaletteOpen: false }),
      toggleCommandPalette: () =>
        set((state) => ({ commandPaletteOpen: !state.commandPaletteOpen })),
    }),
    {
      name: 's2d.ui.store',
      storage: createJSONStorage(() =>
        typeof window === 'undefined'
          ? (undefined as unknown as Storage)
          : window.localStorage,
      ),
      partialize: (state) => ({
        activeTool: state.activeTool,
        panels: state.panels,
        layout: state.layout,
      }),
    },
  ),
);
