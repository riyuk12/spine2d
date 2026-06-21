# @s2d/editor-ui — Contract

The editor UI shell. Owns layout, theming, hotkeys, and a kit of composable
panels and widgets. Holds no scene state — callers pass data and command
handlers in via props.

## Public Surface

Import everything from the root barrel — no deep imports:

```ts
import {
  ThemeProvider, Shell, TopBar, StatusBar,
  ToolsPalette, Hierarchy, Inspector, AssetBrowser, AtlasViewer,
  StateMachineEditor, PerfHUD,
  IconButton, Panel, EmptyHint, NumberDrag, Vec2Input, Vec3Input, ColorPicker,
  HotkeyRegistry, hotkeys, useHotkey, CheatsheetOverlay,
  CommandPalette, useUIStore, TOOLS,
} from '@s2d/editor-ui';
import '@s2d/editor-ui/theme.css';
```

## Theming

CSS custom properties under `:root`, switched via `[data-theme]` on
`<html>`. `ThemeProvider` toggles `data-theme` and `data-density`,
persists to localStorage (`s2d.ui.theme`, `s2d.ui.density`).

**Themes:** `dark` (default), `light`, `hc` (high-contrast).
**Densities:** `comfortable` (default), `compact`.

### Token namespace
| Prefix | Purpose |
|---|---|
| `--s2d-bg-*` | Surface backgrounds (0..3, hover, active) |
| `--s2d-border-*` | Borders (1, 2, strong) |
| `--s2d-text-*` | Foreground (1..3, disabled) |
| `--s2d-accent*` | Brand / focus accent |
| `--s2d-success/warn/error/info` | Status |
| `--s2d-select*` | Selected-entity color |
| `--s2d-space-*` | Spacing scale |
| `--s2d-radius-*` | Corner radii |
| `--s2d-font-sans/mono` | Type families |
| `--s2d-fs-*` | Font sizes |
| `--s2d-topbar-h`, `--s2d-tools-w`, `--s2d-row-h`, `--s2d-control-h` | Layout dims |
| `--s2d-shadow-*` | Elevation |
| `--s2d-z-*` | Z-index stack |

All UI components consume tokens only — never hard-code colors or
spacing. Caller may override any token at any DOM scope.

## Layout

`<Shell>` is a slotted layout: pass `topBar`, `toolsPalette`,
`hierarchy`, `assets`, `viewport`, `timeline`, `inspector`, `statusBar`,
`overlays`. The shell is dumb about which panels are wired — it only
renders/hides regions based on `useUIStore().panels` and persists split
sizes via `react-resizable-panels`' `autoSaveId` (`s2d.layout.*`).

Panel visibility flags are: `hierarchy`, `inspector`, `assets`,
`timeline`, `atlas`, `stateMachine`, `perfHud`. Use
`useUIStore.setState` or `togglePanel` to flip them.

## Tools

Mutually exclusive set of 7: `select | bone | mesh | weight | pose | ik
| pan`. The active tool lives in `useUIStore().activeTool`. Hotkeys
(V/B/M/W/P/I/H) are registered by `<ToolsPalette>`.

## Hotkey Registry

`HotkeyRegistry` provides `register(key, handler, options)`,
`enableContext` / `disableContext`, `attach(document)`. Default
singleton `hotkeys` is auto-attached by `<Shell>`.

- Key format: `"Cmd+K"`, `"Shift+/"`, `"Mod+S"`. `mod` = ⌘ on macOS,
  Ctrl elsewhere.
- Contexts: any string; `global` is enabled by default.
- LIFO resolution within a context.
- **Hotkeys never fire from `<input>`, `<textarea>`, `<select>`, or
  contentEditable** unless `allowInInputs: true`.
- React binding: `useHotkey(key, handler, { context, description, ... })`.
- `<CheatsheetOverlay>` toggled via the shell's hotkey wiring (typically
  bound to `?`), reads `hotkeys.list()`.

## State Store (`useUIStore`)

Zustand store, partially persisted to localStorage
(`s2d.ui.store` — only `activeTool`, `panels`, `layout`). Telemetry,
selection, modal/overlay flags are runtime-only.

```ts
const { activeTool, selection, panels, layout, telemetry,
  setActiveTool, setSelection, togglePanel, setLayout, setTelemetry,
  openCommandPalette, toggleCheatsheet } = useUIStore();
```

## Widget Conventions

- **NumberDrag** — primary numeric input. Drag = scrub; double-click =
  type. Shift = ×10, Alt = ×0.1. Emits `onChange` continuously, optional
  `onCommit` on release.
- **Vec2Input / Vec3Input** — labelled compositions of `NumberDrag`.
- **ColorPicker** — RGBA + hex; Radix Popover.
- **IconButton** — tooltip + optional hotkey badge; `active` highlight.
- **Panel** — chrome (title, toolbar, scroll body). `flush` disables
  internal padding.

## Command Palette

`<CommandPalette actions={[...]} />` opened via store
(`openCommandPalette`). Cmd+K binding is up to the consumer.

```ts
interface CommandAction {
  id: string;
  title: string;
  group?: string;
  hotkey?: string;
  icon?: React.ReactNode;
  keywords?: string[];
  run(): void;
}
```

Fuzzy match: subsequence with gap penalty.

## UX Invariants

1. Every panel must be hideable via `togglePanel(panelId)`.
2. Hotkeys never fire from text inputs (default).
3. Tools are mutually exclusive — `setActiveTool` clobbers.
4. `<Inspector>` renders `<EmptyHint>` when `selection.kind === 'none'`.
5. Layout sizes persist via `react-resizable-panels` `autoSaveId` keys
   prefixed `s2d.layout.*`. Visibility persists via `s2d.ui.store`.
6. Tooltips on all icon-only controls.

## What this package does NOT do

- No scene/document mutation. Pass `onReparent`, `onImport`, etc., as
  props.
- No WebGPU. Viewport is a slot.
- No timeline keyframe logic — `@s2d/timeline` owns that, this package
  only renders the bottom region as a slot.
- No file IO. Consumer wires menus to its own adapters.
