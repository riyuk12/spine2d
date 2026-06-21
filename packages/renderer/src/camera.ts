/**
 * 2D orthographic camera with pan + zoom.
 *
 * Produces a column-major mat4 view-projection suitable for both WebGPU
 * (clip-space y-up, depth 0..1) and WebGL2 (the y-up version uploads fine
 * to a GL shader; depth range differs but we don't write depth).
 *
 * Zero allocations after construction — `viewProj` is a reusable Float32Array.
 */
export class Camera2D {
  /** World-space position the camera is centered on. */
  x = 0;
  y = 0;

  /** Pixels per world-unit. zoom=1 means 1 world unit = 1 pixel. */
  zoom = 1;

  /** Viewport in CSS pixels. */
  viewportWidth = 1;
  viewportHeight = 1;

  /** Cached view-projection. Call `update()` after mutating any field. */
  readonly viewProj = new Float32Array(16);

  private _dirty = true;

  setViewport(width: number, height: number): void {
    if (width !== this.viewportWidth || height !== this.viewportHeight) {
      this.viewportWidth = width;
      this.viewportHeight = height;
      this._dirty = true;
    }
  }

  pan(dxPx: number, dyPx: number): void {
    // Convert pixel delta to world delta.
    this.x -= dxPx / this.zoom;
    this.y -= dyPx / this.zoom;
    this._dirty = true;
  }

  /**
   * Zoom by `factor` around the screen-space pivot point.
   * Keeps the world point under the pivot stationary on screen.
   */
  zoomAt(pivotPxX: number, pivotPxY: number, factor: number): void {
    const worldBefore = this.screenToWorld(pivotPxX, pivotPxY, _tmp2);
    this.zoom *= factor;
    if (this.zoom < 1e-4) this.zoom = 1e-4;
    if (this.zoom > 1e6) this.zoom = 1e6;
    const worldAfter = this.screenToWorld(pivotPxX, pivotPxY, _tmp3);
    this.x += worldBefore[0]! - worldAfter[0]!;
    this.y += worldBefore[1]! - worldAfter[1]!;
    this._dirty = true;
  }

  /**
   * Convert screen-pixel coords (origin top-left) to world coords.
   * Writes into `out` and returns it.
   */
  screenToWorld(px: number, py: number, out: Float32Array): Float32Array {
    const w = this.viewportWidth;
    const h = this.viewportHeight;
    // Normalized device-ish coords (-1..1), y flipped because screen is y-down.
    const ndcX = (px / w) * 2 - 1;
    const ndcY = 1 - (py / h) * 2;
    // Inverse of the ortho projection at this zoom.
    out[0] = this.x + (ndcX * w * 0.5) / this.zoom;
    out[1] = this.y + (ndcY * h * 0.5) / this.zoom;
    return out;
  }

  /** Recompute `viewProj` if any field changed since the last update. */
  update(): Float32Array {
    if (!this._dirty) return this.viewProj;

    const w = this.viewportWidth;
    const h = this.viewportHeight;
    const z = this.zoom;

    // Ortho extents in world units.
    const halfW = w / (2 * z);
    const halfH = h / (2 * z);
    const l = this.x - halfW;
    const r = this.x + halfW;
    const b = this.y - halfH;
    const t = this.y + halfH;
    const n = -1;
    const f = 1;

    // Column-major ortho. WebGPU clip-z 0..1, WebGL -1..1 — we never write
    // depth so the difference is harmless.
    const m = this.viewProj;
    m[0] = 2 / (r - l);
    m[1] = 0;
    m[2] = 0;
    m[3] = 0;

    m[4] = 0;
    m[5] = 2 / (t - b);
    m[6] = 0;
    m[7] = 0;

    m[8] = 0;
    m[9] = 0;
    m[10] = -2 / (f - n);
    m[11] = 0;

    m[12] = -(r + l) / (r - l);
    m[13] = -(t + b) / (t - b);
    m[14] = -(f + n) / (f - n);
    m[15] = 1;

    this._dirty = false;
    return m;
  }

  markDirty(): void {
    this._dirty = true;
  }
}

const _tmp2 = new Float32Array(2);
const _tmp3 = new Float32Array(2);
