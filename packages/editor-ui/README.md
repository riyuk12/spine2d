# @s2d/editor-ui

Editor UI shell for spine2d — layout, panels, theming, hotkeys, widgets.

```
pnpm --filter @s2d/editor-ui build
```

See `CONTRACT.md` for the full public API and theming tokens.

## Wiring

```tsx
import {
  ThemeProvider, Shell, TopBar, StatusBar,
  ToolsPalette, Hierarchy, Inspector, AssetBrowser,
  CheatsheetOverlay, CommandPalette,
} from '@s2d/editor-ui';
import '@s2d/editor-ui/theme.css';

<ThemeProvider>
  <Shell
    topBar={<TopBar menus={...} />}
    toolsPalette={<ToolsPalette />}
    hierarchy={<Hierarchy nodes={...} />}
    assets={<AssetBrowser items={...} />}
    viewport={<YourCanvas />}
    timeline={<YourTimeline />}
    inspector={<Inspector />}
    statusBar={<StatusBar />}
    overlays={
      <>
        <CommandPalette actions={...} />
        <CheatsheetOverlay />
      </>
    }
  />
</ThemeProvider>
```
