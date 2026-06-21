/**
 * @s2d/timeline — public barrel.
 *
 * See CONTRACT.md for the API surface guarantee.
 */

// Top-level UI
export {
  Timeline,
  type TimelineProps,
  type TimelineMode,
  type TimelineActions,
} from './Timeline.js';

// Sub-components (useful for custom layouts).
export { TimeRuler, type TimeRulerProps } from './TimeRuler.js';
export { Playhead, type PlayheadProps, type PlayheadSnap } from './Playhead.js';
export {
  TrackList,
  buildTrackRows,
  type TrackListProps,
  type TrackListState,
  type TrackRow,
} from './TrackList.js';
export { DopeSheet, type DopeSheetProps } from './DopeSheet.js';
export { CurveEditor, type CurveEditorProps } from './CurveEditor.js';
export { Transport, type TransportProps } from './transport.js';

// Rendering primitives (canvas-only, no React).
export {
  renderDopeSheet,
  drawDiamond,
  pickKeyframe,
  pickKeyframesInRect,
  colorForTrack,
  DIAMOND_HALF,
  ROW_HEIGHT,
  type KeyframeTheme,
  type RenderRow,
  type RenderRequest,
} from './keyframe-render.js';

export {
  renderCurve,
  sampleSegmentPx,
  sampleBezierSegment,
  cubicBezier,
  keyframeValueAsNumber,
  valueToPx,
  pxToValue,
  type CurveTheme,
  type CurveViewport,
  type CurveRenderRequest,
} from './curve-render.js';

// Viewport math.
export {
  timeToPx,
  pxToTime,
  snapToFrame,
  clampZoom,
  visibleDuration,
  visibleRange,
  chooseTickSpacing,
  DEFAULT_ZOOM,
  MIN_ZOOM,
  MAX_ZOOM,
  type Viewport,
} from './viewport.js';

// Stateful helpers.
export {
  PlaybackController,
  type PlaybackOptions,
  type PlaybackEvent,
  type PlaybackListener,
} from './playback.js';

export {
  AutoKeyManager,
  type AutoKeyOptions,
  type PropertySample,
  type FindKeyframeAtTime,
  type Dispatch as AutoKeyDispatch,
} from './auto-key.js';

export {
  Coalescer,
  type CoalesceFlush,
  type CoalescerOptions,
} from './coalesce.js';

// Selection store.
export {
  KeyframeSelection,
  type KeyframeRef,
  type SelectionListener,
} from './selection.js';

// Hotkeys.
export {
  registerTimelineHotkeys,
  TIMELINE_CONTEXT,
  TIMELINE_HOTKEYS,
  type TimelineHotkeyHandlers,
  type TimelineHotkeyDescriptor,
} from './hotkeys.js';
