# `@s2d/viewport` — Contract

Module 13 of the spine2d plan. The interactive editing surface: a WebGPU
canvas + SVG gizmo overlay + tool framework.

## What this package owns

- The viewport React component (`Viewport`) — mounts a `<canvas>`, owns the
  `Renderer` from `@s2d/renderer`, drives an rAF loop, subscribes to the
  document and selection stores, dispatches pointer events to the active
  tool, and renders gizmos via an absolutely-positioned SVG overlay.
- The tool framework — a `Tool` interface and concrete tools for
  `select`, `bone`, `mesh`, `weight`, `pose`, `ik`, `pan`.
- Camera gestures — pan, zoom-at-cursor, fit-to-bounds, 100%,
  trackpad pinch/two-finger-drag, space-drag.
- Hit testing against bones, mesh vertices, and gizmo handles.
- Coord helpers (`screen <-> world`) and snap helpers (grid + discrete
  targets).
- Onion-skin bookkeeping.

## What this package does NOT own

- The actual GPU draw passes — `@s2d/renderer` does that.
- Document mutations — tools dispatch commands via `DocumentStore.dispatch`
  and never write to state directly.
- Building the renderer `Scene` from the document — the consuming app
  supplies a `buildScene` callback.
- Hotkey global config — that's `@s2d/editor-ui`.
- Timeline / keyframe authoring — that's the timeline module. The
  `PoseTool` has an opt-in `autoKey` flag that flags state to that
  module but doesn't write keyframes itself.

## Public API

```ts
import {
  // React entry point
  Viewport,
  // Tools
  ToolManagerProvider,
  createDefaultRegistry,
  useActiveTool,
  useToolRegistry,
  SelectTool, BoneTool, MeshTool, WeightTool, PoseTool, IkTool, PanTool,
  // Camera
  CameraController,
  // Coords / snap / hit-test
  screenToWorld, worldToScreen, snapPoint,
  hitTestBones, hitTestMeshVertex, hitTestTransformGizmo,
  // Onion-skin
  OnionSkinController, computeOnionSkinFrames,
  // Gizmos (consumable directly for custom overlays)
  TransformGizmo, MarqueeBox, BoneOverlay, MeshOverlay,
} from '@s2d/viewport';
```

### `Viewport`

```tsx
<Viewport
  document={documentStore}
  selection={selectionStore}
  buildScene={({ doc, viewProj, viewportWidth, viewportHeight, time }) => scene}
  activeAnimationId={animId}
  playheadTime={t}
  rebuildDebounceMs={0}
/>
```

- Mounts a `<canvas>` sized via `ResizeObserver`.
- Initialises a `Renderer` and runs the rAF loop.
- Subscribes to `DocumentStore` (rebuild overlay; optionally debounced)
  and `SelectionStore` (highlight overlay).
- Translates DOM pointer / wheel / key events into normalised
  `Viewport{Pointer,Wheel,Key}Event`s and dispatches them to the active
  tool.
- Renders gizmos / handles via an SVG overlay layered above the canvas
  (`pointer-events: none`).
- The active tool is read from `@s2d/editor-ui`'s `useUIStore` —
  switching tool there triggers `deactivate` / `activate` here.

### `Tool` interface

```ts
interface Tool {
  id: 'select' | 'bone' | 'mesh' | 'weight' | 'pose' | 'ik' | 'pan';
  cursor: string;
  activate(ctx: ToolContext): void;
  deactivate(ctx: ToolContext): void;
  onPointerDown(ev: ViewportPointerEvent, ctx: ToolContext): void;
  onPointerMove(ev: ViewportPointerEvent, ctx: ToolContext): void;
  onPointerUp(ev: ViewportPointerEvent, ctx: ToolContext): void;
  onWheel(ev: ViewportWheelEvent, ctx: ToolContext): void;
  onKeyDown(ev: ViewportKeyEvent, ctx: ToolContext): void;
  onKeyUp?(ev: ViewportKeyEvent, ctx: ToolContext): void;
  renderOverlay(ctx: ToolContext): ReactNode;
}
```

`ToolContext` exposes:

- `document` — the `DocumentStore`. Tools dispatch commands here.
- `selection` — the `SelectionStore`. Tools mutate this directly.
- `camera` — the `CameraController`.
- `viewport` — current `{ width, height, dpr }` in CSS pixels.
- `modifiers` — live modifier-key state.
- `doc` — snapshot of the document at the moment the event was dispatched.
- `playheadTime`, `activeAnimationId`.
- `invalidateOverlay()` — request an SVG overlay redraw.

Tools must never mutate `doc` directly. They must dispatch through
`ctx.document.dispatch(command)` so undo/redo and persistence stay
consistent.

### Camera shortcuts

| Combo                | Effect                       |
|----------------------|------------------------------|
| Wheel                | Zoom at cursor               |
| Ctrl+Wheel / pinch   | Zoom at cursor               |
| Two-finger drag      | Pan                          |
| Space+drag           | Pan                          |
| Cmd/Ctrl + 0         | Fit to bounds                |
| Cmd/Ctrl + 1         | Reset zoom to 100%           |
| H                    | Pan tool                     |

### Tool shortcuts (per-tool)

| Tool   | Shortcut                | Action                                |
|--------|-------------------------|---------------------------------------|
| Select | G / R / S               | Grab / Rotate / Scale quick-modal     |
| Select | X / Y (in modal)        | Constrain axis                        |
| Select | Esc (in modal)          | Cancel modal                          |
| Bone   | Click-drag              | Create bone (head→tail)               |
| Bone   | Drag from tip           | Chain (parent = clicked bone)         |
| Bone   | Shift+click             | Branch from head                      |
| Mesh   | Click empty             | Add vertex                            |
| Mesh   | Click vertex + drag     | Move vertex                           |
| Mesh   | Shift+click vertex×2    | (Reserved) edge insertion             |
| Mesh   | Del / Backspace         | Remove selected vertex                |
| Weight | Drag                    | Paint weight for selected bone        |
| Weight | `[` / `]`               | Decrease / increase radius            |
| Weight | X                       | Toggle add ↔ subtract                 |
| Weight | B + drag                | Resize brush by horizontal drag       |
| Pose   | Drag bone tip           | Rotate bone (head pivot)              |
| Pose   | Drag bone body          | Translate (parent-relative)           |
| Pose   | K                       | Toggle auto-key                       |
| IK     | Click bone tip          | Create IK target on that chain        |
| IK     | Drag target             | Preview IK pose (two-bone / CCD)      |

## Coordinate conventions

- Screen: CSS pixels, origin top-left, y-down.
- World: y-up, origin at camera centre. Matches `@s2d/renderer`'s
  `Camera2D`.
- `pixelDeltaToWorld(cam, dx, dy)` flips Y.

## Snap

```ts
snapPoint([x, y], {
  threshold: 4,
  targets: [{ kind: 'vertex', point: [10, 10] }],
  gridSize: 1,
});
```

Returns the snapped point + which target it locked to (or `null`).
Discrete targets win over the grid at equal distance.

## Onion-skin

```ts
const ctl = new OnionSkinController();
ctl.toggle();
const ghosts = ctl.framesFor(doc, animationId, playheadTime, fps);
```

Each `OnionSkinFrame` is `{ time, alpha, tint }`. The consumer's
`buildScene` callback is expected to render extra passes for each ghost
when `ctl.config.enabled`.

## Performance notes

- Pointer events are normalised once into `Viewport*Event` shapes;
  helpers in `coords.ts` and `snap.ts` avoid allocations when callers
  pass `out` tuples.
- The SVG overlay redraws only when `invalidateOverlay()` is called or
  when the active tool / selection changes. We do not re-render the SVG
  on every rAF tick.
- `computeBoneWorldFrames` is `O(bones)` and runs only when the overlay
  re-renders.

## Test strategy

- `coords.test.ts` — screen<->world roundtrip identity at multiple
  pan / zoom configurations.
- `snap.test.ts` — vertex snap, grid snap, threshold behaviour,
  vertex-vs-grid precedence.
- `hit-test.test.ts` — segment-distance math, bone hit at midpoint /
  rotated bone tip, mesh vertex pick, gizmo handle dispatch.
- `marquee.test.ts` — point-in-box and segment-vs-box overlap (used by
  the SelectTool marquee).

GPU integration is exercised in `@s2d/qa` against a real Renderer; this
package targets pure (no-DOM) units only.
