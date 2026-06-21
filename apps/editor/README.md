# @s2d/editor

Vite app shell for the spine2d editor. Composes `@s2d/editor-ui` panels
with mocked scene data and stub command adapters.

## Run

```bash
# from repo root
pnpm install
pnpm --filter @s2d/editor dev
```

Open http://localhost:5173.

## Build

```bash
pnpm --filter @s2d/editor build
```

## Architecture

- `src/main.tsx` — React root + `ThemeProvider`.
- `src/App.tsx` — wires `<Shell>` to mocks, registers global hotkeys, builds
  menus and command-palette actions.
- `src/ViewportStub.tsx` — placeholder canvas (becomes the WebGPU surface
  later).
- `src/TimelineStub.tsx` — placeholder timeline (replaced by `@s2d/timeline`).
- `src/mocks/scene.ts` — mock scene tree, assets, atlas sprites, state
  machine.
- `src/mocks/adapters.ts` — stub document/playback adapters; console-log only.

## Hotkeys

| Key | Action |
|---|---|
| V/B/M/W/P/I/H | Activate tool |
| `?` or Shift+/ | Show keyboard shortcuts |
| Cmd/Ctrl + K | Command palette |
| Cmd/Ctrl + S | Save |
| Cmd/Ctrl + Shift + S | Save As |
| Cmd/Ctrl + O | Open |
| Cmd/Ctrl + N | New project |
| Cmd/Ctrl + E | Export |
| Cmd/Ctrl + Z / Shift+Z | Undo / Redo |
| Space | Play / pause |

Hotkeys do not fire inside text inputs.
