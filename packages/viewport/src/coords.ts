/**
 * Screen <-> world coordinate helpers.
 *
 * The viewport uses the same orthographic camera convention as
 * `@s2d/renderer`'s `Camera2D`:
 *   - Screen origin is top-left, y-down, in CSS pixels.
 *   - World origin lives at `(camera.x, camera.y)` and is y-up.
 *   - `zoom` is "pixels per world unit": zoom=2 means 1 world unit = 2px.
 *
 * These helpers don't allocate when callers supply an `out` tuple.
 */

export interface CameraLike {
  x: number;
  y: number;
  zoom: number;
  viewportWidth: number;
  viewportHeight: number;
}

export type Point = [number, number];

/**
 * Convert CSS-pixel screen coords (origin top-left, y-down) to world coords.
 * Pure: never reads from a canvas DOM element.
 */
export function screenToWorld(
  cam: CameraLike,
  px: number,
  py: number,
  out: Point = [0, 0],
): Point {
  const w = cam.viewportWidth;
  const h = cam.viewportHeight;
  const ndcX = (px / w) * 2 - 1;
  const ndcY = 1 - (py / h) * 2;
  out[0] = cam.x + (ndcX * w * 0.5) / cam.zoom;
  out[1] = cam.y + (ndcY * h * 0.5) / cam.zoom;
  return out;
}

/**
 * Convert world coords back to CSS-pixel screen coords.
 */
export function worldToScreen(
  cam: CameraLike,
  wx: number,
  wy: number,
  out: Point = [0, 0],
): Point {
  const w = cam.viewportWidth;
  const h = cam.viewportHeight;
  const ndcX = (wx - cam.x) * cam.zoom / (w * 0.5);
  const ndcY = (wy - cam.y) * cam.zoom / (h * 0.5);
  out[0] = (ndcX + 1) * 0.5 * w;
  out[1] = (1 - ndcY) * 0.5 * h;
  return out;
}

/**
 * Convert a pixel delta (e.g. a drag delta) to a world delta. Y is flipped
 * because screen y grows downward and world y grows upward.
 */
export function pixelDeltaToWorld(
  cam: CameraLike,
  dxPx: number,
  dyPx: number,
  out: Point = [0, 0],
): Point {
  out[0] = dxPx / cam.zoom;
  out[1] = -dyPx / cam.zoom;
  return out;
}

/**
 * Cheap roundtrip helper used by tests — `screenToWorld` then `worldToScreen`
 * must reproduce the original pixel within a small numerical epsilon.
 */
export function roundtripScreen(
  cam: CameraLike,
  px: number,
  py: number,
): Point {
  const w = screenToWorld(cam, px, py);
  return worldToScreen(cam, w[0], w[1]);
}
