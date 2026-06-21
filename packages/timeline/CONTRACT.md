# @s2d/timeline — Contract

The `@s2d/timeline` package is the editor's timeline UI: dope sheet, curve
editor, time ruler, playhead, transport bar, and the supporting state
machines for playback, auto-key, keyframe selection, and rapid-edit
coalescing. It is the only place in the editor that should render
keyframes; everywhere else dispatches commands and lets this package
display the resulting animation.

This document is the stability contract. The barrel re-exports listed here
will not change shape across patch releases without a changeset note.

---

## Module overview

| Export | Purpose |
|---|---|
| `Timeline` | Top-level React component composing the whole UI. |
| `TimeRuler` | Horizontal time/frame ruler with loop handles. |
| `Playhead` | Vertical scrubber line with snap-to-frame head. |
| `TrackList` | Left panel; virtualized; grouped by entity. |
| `DopeSheet` | Canvas-rendered diamond grid + marquee select + drag retime. |
| `CurveEditor` | Bezier curve editor; draggable tangent handles. |
| `Transport` | Stateless transport bar (play/pause/loop/auto-key). |
| `PlaybackController` | Plain JS class; rAF-driven playback state machine. |
| `AutoKeyManager` | Value-diffing auto-key, dispatches doc commands. |
| `Coalescer` | Frame-coalescing helper for drag updates. |
| `KeyframeSelection` | Separate selection store for (track, keyframe) tuples. |
| `registerTimelineHotkeys` | Binds K / Delete / Shift+D / I / O / Space / arrows in a `HotkeyRegistry`. |
| `renderDopeSheet`, `renderCurve` | Pure canvas drawing functions. |
| `pickKeyframe`, `pickKeyframesInRect` | Hit-testing helpers. |
| `timeToPx`, `pxToTime`, `snapToFrame`, `chooseTickSpacing` | Viewport math. |

---

## Composition

```tsx
import { Timeline } from '@s2d/timeline';
import '@s2d/editor-ui/theme.css';

<Timeline
  store={documentStore}
  animationId={activeAnimationId}
  width={1200}
  height={300}
  trackListWidth={220}
  initialMode="dope"
/>;
```

`Timeline` subscribes to the supplied `DocumentStore` and re-reads the
animation on every commit; it owns its own zoom/scroll/mode/selection
state. Hotkeys are not auto-bound — wire them up at the app layer with
`registerTimelineHotkeys(registry, handlers)` so the host editor controls
context-switching.

### Performance contract

* The **track list** is virtualized via `@tanstack/react-virtual`. At most
  `visibleRows + overscan` row elements exist regardless of total track
  count.
* The **dope sheet** is a single `<canvas>`. Keyframes are diamonds drawn
  by `renderDopeSheet`; we never spawn a DOM node per keyframe.
* The **curve editor** is also canvas-only. Bezier curves are sampled at
  the viewport's pixel resolution (1 sample per x-pixel, capped at 200 per
  segment) and drawn with `lineTo`.
* Inspector-binding callbacks must debounce ~16ms during scrubbing. The
  built-in `Coalescer` collects rapid drag updates and flushes them at
  rAF cadence; with `begin()`/`end()` markers the document store can
  coalesce them into a single undo entry.

### State ownership

* The **document** owns: animation, tracks, keyframes, loop region (on
  `AnimationDoc.loopStart` / `loopEnd`).
* The **timeline** owns (ephemeral): zoom, scroll, mode (dope/curve),
  collapsed/hidden/locked sets, keyframe selection, playhead time.
* **All edits** go through `@s2d/document` commands (`addKeyframe`,
  `setKeyframeValue`, `setKeyframeTangent`, `removeKeyframe`). The
  timeline never mutates the document directly.

---

## Sub-component contracts

### `Timeline`

```ts
interface TimelineProps {
  store: DocumentStore;
  animationId: Id;
  width: number;
  height: number;
  trackListWidth?: number;     // default 220
  initialMode?: 'dope' | 'curve';
  snap?: PlayheadSnap;
}
```

### `TimeRuler`

Click anywhere on the ruler to scrub the playhead. Loop markers, when
non-null, render at `loopStart` / `loopEnd` and can be dragged by their
triangular handles.

### `Playhead`

Controlled component. `time` is in seconds. `onTimeChange` fires on drag.
Snap policy is one of:

* `{ kind: 'off' }` — continuous time
* `{ kind: 'frame' }` — snap to every frame at `fps`
* `{ kind: 'nFrames', n: N }` — snap to every N-th frame

### `TrackList`

Tracks are grouped by entity (Bone / Slot / Mesh / DrawOrder / Events).
Groups can be expanded/collapsed. Each track row has a color swatch (color
mapped from track-property type via `colorForTrack`), a visibility toggle,
and a lock toggle.

### `DopeSheet`

Pointer interactions:

| Gesture | Effect |
|---|---|
| Click empty area | Start marquee select |
| Click diamond | Replace selection with that keyframe |
| Shift+click diamond | Add to selection |
| Cmd/Ctrl+click diamond | Toggle membership |
| Drag a selected diamond | Retime all selected keyframes by the same Δt; snaps to frame |
| Right-click | `onContextMenu(event, target)` — host shows interpolation/delete/copy menu |
| Hover | Tooltip with `t=...s v=...` |

`onRetime(moves, gesture)` fires `gesture === 'start'` on pointerdown,
many `'move'` events during drag, and `'end'` on pointerup. Hosts should
forward `start`/`end` to a `Coalescer` (or directly to an undo-stack
coalesce key).

### `CurveEditor`

Renders bezier interpolation curves for the supplied `trackIds`. Drag a
tangent handle of a selected keyframe to reshape easing; `onTangentChange`
emits with the same `start` / `move` / `end` gesture protocol as
`DopeSheet`.

### `Transport`

Pure presentational. Hosts pass the playback state and receive callbacks
for each control. The right-side `extras` slot is rendered as a flex
child so the dope/curve mode toggle (or anything else) can live there.

### `PlaybackController`

```ts
const p = new PlaybackController({ duration: 2.5, loop: true });
p.subscribe((time, event) => { /* event.kind: play|pause|stop|tick|loop|scrub */ });
p.play();           // forward
p.play(-1);         // backward
p.pause();
p.stop();
p.scrubTo(1.0);
p.stepFrames(1, 60);
p.dispose();
```

* `tick(dt)` is callable directly for tests with a fake clock.
* The controller does not own the playhead time — it reports it.

### `AutoKeyManager`

```ts
const mgr = new AutoKeyManager(
  (cmd) => store.dispatch(cmd),
  (animId, trackId, time, tol) => /* lookup */ null,
);
mgr.setEnabled(true);
mgr.setPlayhead(playhead);
mgr.sample({ animationId, trackId, value });
```

* When enabled, each `sample()` that differs from the last sample for
  the same `(animationId, trackId)` pair dispatches either
  `addKeyframe` (no existing key at the playhead) or `setKeyframeValue`
  (otherwise) through the supplied dispatch.
* Numeric equality uses a small epsilon (`1e-6` default).
* `reset()` clears the diff cache (call on document replacement).

### `Coalescer<T>`

```ts
const c = new Coalescer<MyUpdate>((key, latest) => dispatch(...));
c.begin();
c.push('kf1|time', { ... });
c.push('kf1|time', { ... });  // earlier value dropped
c.end();                      // flushes synchronously
```

Useful for retime, tangent drag, scrubbing-with-auto-key, etc.

### `KeyframeSelection`

```ts
const sel = new KeyframeSelection();
sel.selectOnly(ref);
sel.addToSelection(ref);   // shift+click
sel.toggle(ref);           // cmd+click
sel.selectRange(ref, all); // range-select
sel.list();                // snapshot
sel.subscribe(fn);
```

---

## Hotkeys

`registerTimelineHotkeys(registry, handlers, context?)` binds:

| Key | Action |
|---|---|
| `Space` | `togglePlay()` |
| `K` | `addKeyframe()` |
| `Delete` / `Backspace` | `deleteSelection()` |
| `Shift+D` | `duplicateSelection()` |
| `I` | `setLoopIn()` |
| `O` | `setLoopOut()` |
| `←` / `,` | `stepFrame(-1)` |
| `→` / `.` | `stepFrame(+1)` |

Default context is `'timeline'`. The caller is responsible for enabling
that context (via `HotkeyRegistry.enableContext('timeline')`) while the
timeline is focused.

---

## Theming

Colors come from `@s2d/editor-ui` CSS custom properties:

| Token | Used for |
|---|---|
| `--s2d-bg-1` / `--s2d-bg-2` | Panel backgrounds |
| `--s2d-border-1` | Row dividers, panel borders |
| `--s2d-text-1` / `--s2d-text-2` | Labels |
| `--s2d-accent` | Playhead line, active mode button |
| `--s2d-select` | Selected keyframe diamonds |
| `--s2d-bone`, `--s2d-mesh`, etc. | Per-property track color chips |

Canvas code paths use literal hex fallbacks (CSS vars don't resolve
through `ctx.fillStyle`) but the React layer reads tokens from CSS, so
theme switching applies to chrome immediately and to keyframe colors when
the host passes a resolved `theme` prop.

---

## Examples

### Wire up hotkeys

```ts
import { registerTimelineHotkeys, TIMELINE_CONTEXT } from '@s2d/timeline';
import { hotkeys } from '@s2d/editor-ui';

hotkeys.enableContext(TIMELINE_CONTEXT);

const off = registerTimelineHotkeys(hotkeys, {
  togglePlay:   () => playbackRef.current.toggle(),
  addKeyframe:  () => inspectorRef.current.addKeyframeAtPlayhead(),
  deleteSelection: () => timelineRef.current.deleteSelection(),
  duplicateSelection: () => timelineRef.current.duplicateSelection(),
  setLoopIn:    () => timelineRef.current.setLoopIn(),
  setLoopOut:   () => timelineRef.current.setLoopOut(),
  stepFrame:    (d) => playbackRef.current.stepFrames(d, fps),
});
// later
off();
```

### Stand up a minimal dope sheet outside `Timeline`

```tsx
<DopeSheet
  doc={doc}
  animation={anim}
  viewport={{ zoom: 200, scroll: 0, width: 800 }}
  height={300}
  scrollTop={0}
  fps={60}
  trackState={{ collapsed: new Set(), hidden: new Set(), locked: new Set() }}
  selection={selectionRef.current}
  onRetime={(moves, gesture) => {
    if (gesture === 'start') coalescer.begin();
    if (gesture === 'end')   coalescer.end();
    for (const m of moves) coalescer.push(m.keyframeId, m);
  }}
/>
```

---

## Stability

* All exports listed in `src/index.ts` are public.
* Internal modules (anything not re-exported) may change without notice.
* Canvas rendering output is *visual* — do not pixel-diff it in CI;
  unit-test the geometry helpers (`pickKeyframe`, `sampleSegmentPx`,
  `timeToPx`) instead. The `__tests__/` suite covers the load-bearing math.
