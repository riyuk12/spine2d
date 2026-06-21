/**
 * Viewport / coordinate math for the timeline.
 *
 * The timeline shows a [scroll, scroll + width/zoom] window of time. All
 * pixel ↔ time conversions happen through these helpers so we can unit-test
 * them in isolation (no DOM required) and reuse them inside the canvas
 * renderers.
 *
 * Time is always in seconds. Zoom is in pixels-per-second.
 */

export interface Viewport {
  /** Pixels per second of horizontal scale. */
  zoom: number;
  /** Scroll position (left edge of the visible region) in seconds. */
  scroll: number;
  /** Visible width of the dope-sheet area in pixels. */
  width: number;
}

export const DEFAULT_ZOOM = 120; // px/s — 1 frame at 60fps = 2px
export const MIN_ZOOM = 4;
export const MAX_ZOOM = 4000;

/** Time in seconds → pixel X relative to the dope-sheet's left edge. */
export function timeToPx(viewport: Viewport, timeSec: number): number {
  return (timeSec - viewport.scroll) * viewport.zoom;
}

/** Pixel X relative to dope-sheet left edge → time in seconds. */
export function pxToTime(viewport: Viewport, px: number): number {
  return px / viewport.zoom + viewport.scroll;
}

/** Round time to the nearest frame at the given fps. */
export function snapToFrame(
  timeSec: number,
  fps: number,
  every = 1,
): number {
  if (fps <= 0 || every <= 0) return timeSec;
  const frameDur = every / fps;
  return Math.round(timeSec / frameDur) * frameDur;
}

/** Clamp the zoom to allowed range. */
export function clampZoom(zoom: number): number {
  if (zoom < MIN_ZOOM) return MIN_ZOOM;
  if (zoom > MAX_ZOOM) return MAX_ZOOM;
  return zoom;
}

/** Number of visible seconds in the viewport. */
export function visibleDuration(viewport: Viewport): number {
  return viewport.width / viewport.zoom;
}

/** Inclusive [start, end] visible time window. */
export function visibleRange(viewport: Viewport): readonly [number, number] {
  return [viewport.scroll, viewport.scroll + visibleDuration(viewport)] as const;
}

/**
 * Choose a "nice" tick spacing in seconds so labels don't overlap.
 *
 * Returns spacing such that ticks every `spacing` seconds are at least
 * `minPxBetween` pixels apart on screen.
 */
export function chooseTickSpacing(
  zoom: number,
  minPxBetween = 60,
): number {
  const minSec = minPxBetween / zoom;
  // 1, 2, 5, 10, 20, 50, ... scaled by power of 10.
  const candidates = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300, 600];
  for (const c of candidates) {
    if (c >= minSec) return c;
  }
  return candidates[candidates.length - 1]!;
}
