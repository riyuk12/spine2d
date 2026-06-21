// Theme
export {
  ThemeProvider,
  useTheme,
  type ThemeName,
  type Density,
  type ThemeProviderProps,
} from './theme/ThemeProvider';

// Layout
export { Shell, type ShellSlots } from './layout/Shell';
export {
  TopBar,
  type TopBarProps,
  type TopBarMenu,
  type MenuItem,
} from './layout/TopBar';
export { StatusBar, type StatusBarProps } from './layout/StatusBar';
export {
  ErrorBoundary,
  type ErrorBoundaryProps,
} from './layout/ErrorBoundary';

// Panels
export { ToolsPalette } from './panels/ToolsPalette';
export {
  Hierarchy,
  type HierarchyProps,
  type SceneNode,
  type SceneNodeKind,
} from './panels/Hierarchy';
export { Inspector } from './panels/Inspector';
export {
  AssetBrowser,
  type AssetBrowserProps,
  type AssetItem,
} from './panels/AssetBrowser';
export {
  AtlasViewer,
  type AtlasViewerProps,
  type AtlasSprite,
} from './panels/AtlasViewer';
export {
  StateMachineEditor,
  type StateMachineEditorProps,
  type SMState,
  type SMTransition,
} from './panels/StateMachineEditor';
export { PerfHUD, type PerfHUDProps } from './panels/PerfHUD';

// Widgets
export { IconButton, type IconButtonProps } from './widgets/IconButton';
export { Panel, EmptyHint, type PanelProps } from './widgets/Panel';
export { NumberDrag, type NumberDragProps } from './widgets/NumberDrag';
export { Vec2Input, type Vec2, type Vec2InputProps } from './widgets/Vec2Input';
export { Vec3Input, type Vec3, type Vec3InputProps } from './widgets/Vec3Input';
export {
  ColorPicker,
  type ColorPickerProps,
  type RGBA,
} from './widgets/ColorPicker';

// Hotkeys
export {
  HotkeyRegistry,
  hotkeys,
  normalizeKey,
  eventSignature,
  type HotkeyBinding,
  type HotkeyDescriptor,
  type HotkeyUnregister,
  type Modifier,
} from './hotkeys/registry';
export { useHotkey, type UseHotkeyOptions } from './hotkeys/useHotkey';
export { CheatsheetOverlay } from './hotkeys/CheatsheetOverlay';

// Store
export {
  useUIStore,
  TOOLS,
  type UIState,
  type ToolId,
  type ToolDef,
  type Selection,
  type SelectionKind,
  type PanelId,
  type PanelVisibility,
  type PanelLayout,
  type ViewportTelemetry,
} from './store/uiStore';

// Dialogs
export {
  CommandPalette,
  type CommandPaletteProps,
  type CommandAction,
} from './dialogs/CommandPalette';
