/**
 * CameraController wraps `@s2d/renderer`'s `Camera2D` and adds editor-level
 * gestures: trackpad pinch, two-finger drag, space-drag pan, wheel zoom,
 * fit-to-bounds, "100%" reset.
 *
 * Pointer/keyboard events come in as already-normalised CSS-pixel positions
 * — `Viewport.tsx` handles the canvas-rect math.
 */

import { Camera2D } from '@s2d/renderer';

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface CameraControllerOptions {
  /** Padding (world units) added to `fit` bounds so content doesn't kiss the frame. */
  fitPadding?: number;
  /** Min/max zoom in pixels-per-world-unit. */
  minZoom?: number;
  maxZoom?: number;
  /** Wheel ticks → zoom multiplier. */
  wheelStep?: number;
}

const DEFAULT_OPTIONS: Required<CameraControllerOptions> = {
  fitPadding: 32,
  minZoom: 0.05,
  maxZoom: 64,
  wheelStep: 1.0015, // multiplier per pixel of wheel deltaY
};

export class CameraController {
  readonly camera: Camera2D;
  readonly options: Required<CameraControllerOptions>;

  /** True while spacebar is held, so pointer drags pan instead of selecting. */
  spaceHeld = false;

  constructor(camera?: Camera2D, options: CameraControllerOptions = {}) {
    this.camera = camera ?? new Camera2D();
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  /** Set the camera's viewport size in CSS pixels. */
  setViewport(width: number, height: number): void {
    this.camera.setViewport(width, height);
  }

  /** Pan by a pixel delta (positive dx = drag right). */
  pan(dxPx: number, dyPx: number): void {
    this.camera.pan(dxPx, dyPx);
  }

  /**
   * Zoom by `factor` around a screen-space pivot (CSS pixels).
   * Pass `pivot=null` to zoom around the viewport centre.
   */
  zoom(factor: number, pivot: { x: number; y: number } | null = null): void {
    const px = pivot?.x ?? this.camera.viewportWidth * 0.5;
    const py = pivot?.y ?? this.camera.viewportHeight * 0.5;
    const next = this.camera.zoom * factor;
    const clamped = Math.max(this.options.minZoom, Math.min(this.options.maxZoom, next));
    const effective = clamped / this.camera.zoom;
    this.camera.zoomAt(px, py, effective);
  }

  /**
   * Reset to 100% zoom centered on world origin.
   */
  reset(): void {
    this.camera.x = 0;
    this.camera.y = 0;
    this.camera.zoom = 1;
    this.camera.markDirty();
  }

  /**
   * Fit the camera so `bounds` fully fills the viewport (minus padding).
   */
  fit(bounds: Bounds): void {
    const w = Math.max(1, bounds.maxX - bounds.minX);
    const h = Math.max(1, bounds.maxY - bounds.minY);
    const pad = this.options.fitPadding * 2;
    const zx = (this.camera.viewportWidth - pad) / w;
    const zy = (this.camera.viewportHeight - pad) / h;
    const z = Math.max(this.options.minZoom, Math.min(this.options.maxZoom, Math.min(zx, zy)));
    this.camera.x = (bounds.minX + bounds.maxX) * 0.5;
    this.camera.y = (bounds.minY + bounds.maxY) * 0.5;
    this.camera.zoom = z;
    this.camera.markDirty();
  }

  /**
   * Handle a native `WheelEvent`. Trackpad pinch arrives as
   * `ctrlKey + deltaY`. Two-finger trackpad drag arrives as plain delta
   * without ctrlKey — we treat that as a pan.
   *
   * `cursor` is the cursor position in CSS pixels relative to the canvas.
   */
  handleWheel(ev: {
    deltaX: number;
    deltaY: number;
    ctrlKey: boolean;
    metaKey: boolean;
    cursorX: number;
    cursorY: number;
  }): void {
    if (ev.ctrlKey) {
      // Pinch gesture (browsers synthesise ctrlKey for trackpad pinch).
      const factor = Math.pow(this.options.wheelStep, -ev.deltaY);
      this.zoom(factor, { x: ev.cursorX, y: ev.cursorY });
      return;
    }

    // Cmd/Ctrl wheel = zoom on desktop, plain wheel with shift = horizontal pan.
    if (ev.metaKey) {
      const factor = Math.pow(this.options.wheelStep, -ev.deltaY);
      this.zoom(factor, { x: ev.cursorX, y: ev.cursorY });
      return;
    }

    // Two-finger drag (trackpad) or shift+wheel — pan.
    this.pan(-ev.deltaX, -ev.deltaY);
  }

  /**
   * Apply a keyboard shortcut. Returns `true` if consumed.
   * Hotkeys handled here are camera-only; tool shortcuts live in tools.
   */
  handleKeyDown(ev: {
    key: string;
    code: string;
    metaKey: boolean;
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
  }, bounds?: Bounds): boolean {
    const mod = ev.metaKey || ev.ctrlKey;
    if (mod && ev.key === '0') {
      if (bounds) this.fit(bounds);
      return true;
    }
    if (mod && ev.key === '1') {
      this.zoom(1 / this.camera.zoom, null);
      return true;
    }
    if (ev.code === 'Space') {
      this.spaceHeld = true;
      return true;
    }
    return false;
  }

  handleKeyUp(ev: { code: string }): boolean {
    if (ev.code === 'Space') {
      this.spaceHeld = false;
      return true;
    }
    return false;
  }
}
