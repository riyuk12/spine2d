/**
 * Module-level singleton for the viewport camera state.
 *
 * The camera lives in `ViewportStub`'s React state, but importers/auto-fit
 * helpers (which run from non-React code paths like `assetAdapter`) need to
 * be able to set it without prop-drilling. We expose a tiny pub/sub here.
 *
 * The setter is registered by `ViewportStub` on mount; callers may invoke
 * `setCamera` at any time and the active mount will pick it up. If no
 * mount is active the call is a no-op (camera is set on next mount via
 * `getInitialCamera`).
 */

export interface CameraState {
  /** World-space focus point — the camera looks at this point. */
  x: number;
  y: number;
  /** Pixels per world unit. */
  zoom: number;
}

type Setter = (next: CameraState) => void;

let _current: CameraState = { x: 0, y: 0, zoom: 1 };
let _setter: Setter | null = null;

/** Called by ViewportStub on mount. Returns an unregister function. */
export function registerCameraSetter(fn: Setter): () => void {
  _setter = fn;
  return () => {
    if (_setter === fn) _setter = null;
  };
}

/** Set the camera. Updates the singleton and notifies the active mount. */
export function setCamera(next: CameraState): void {
  _current = { ...next };
  if (_setter) _setter(_current);
}

/** Read the current camera. */
export function getCamera(): CameraState {
  return _current;
}

/**
 * Fit the camera to a world-space bounding box.
 *
 * `viewport` is the CSS-pixel size of the viewport. `padding` is added on all
 * sides in CSS pixels.
 */
export function fitCameraToBounds(
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  viewport: { width: number; height: number },
  padding = 64,
): void {
  const w = Math.max(1, bounds.maxX - bounds.minX);
  const h = Math.max(1, bounds.maxY - bounds.minY);
  const vw = Math.max(1, viewport.width - padding * 2);
  const vh = Math.max(1, viewport.height - padding * 2);
  const zx = vw / w;
  const zy = vh / h;
  const zoom = Math.max(0.05, Math.min(32, Math.min(zx, zy)));
  setCamera({
    x: (bounds.minX + bounds.maxX) * 0.5,
    y: (bounds.minY + bounds.maxY) * 0.5,
    zoom,
  });
}
