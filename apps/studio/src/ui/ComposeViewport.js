/**
 * Pan/zoom viewport for the 2D compose canvas.
 * Handles wheel-zoom, middle-click pan, and Space+drag pan.
 * Dispatches mouse events to activeTool in world coordinates.
 */
export class ComposeViewport {
  constructor(canvas) {
    this.panX = 0;
    this.panY = 0;
    this.zoom = 1;
    this._canvas = canvas;
    this.activeTool = null;

    this._panning   = false;
    this._spaceDown = false;
    this._panStart  = null;

    this._onWheel     = this._handleWheel.bind(this);
    this._onMouseDown = this._handleMouseDown.bind(this);
    this._onMouseMove = this._handleMouseMove.bind(this);
    this._onMouseUp   = this._handleMouseUp.bind(this);
    this._onDblClick  = this._handleDblClick.bind(this);
    this._onKeyDown   = this._handleKeyDown.bind(this);
    this._onKeyUp     = this._handleKeyUp.bind(this);

    canvas.addEventListener('wheel',     this._onWheel,     { passive: false });
    canvas.addEventListener('mousedown', this._onMouseDown);
    canvas.addEventListener('dblclick',  this._onDblClick);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mouseup',   this._onMouseUp);
    window.addEventListener('keydown',   this._onKeyDown);
    window.addEventListener('keyup',     this._onKeyUp);
  }

  /** Unregister all event listeners. */
  destroy() {
    this._canvas.removeEventListener('wheel',     this._onWheel);
    this._canvas.removeEventListener('mousedown', this._onMouseDown);
    this._canvas.removeEventListener('dblclick',  this._onDblClick);
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('mouseup',   this._onMouseUp);
    window.removeEventListener('keydown',   this._onKeyDown);
    window.removeEventListener('keyup',     this._onKeyUp);
  }

  screenToWorld(sx, sy) {
    return { x: (sx - this.panX) / this.zoom, y: (sy - this.panY) / this.zoom };
  }

  worldToScreen(wx, wy) {
    return { x: wx * this.zoom + this.panX, y: wy * this.zoom + this.panY };
  }

  /** Center and fit a rect (x,y,w,h) in the canvas. */
  fitRect(x, y, w, h) {
    const cw = this._canvas.width, ch = this._canvas.height;
    if (w <= 0 || h <= 0) return;
    const zx = cw / w, zy = ch / h;
    this.zoom = Math.min(zx, zy) * 0.9;
    this.panX = (cw - w * this.zoom) / 2 - x * this.zoom;
    this.panY = (ch - h * this.zoom) / 2 - y * this.zoom;
  }

  /** Apply viewport transform to a 2D context (world → screen). */
  setTransformCtx(ctx) {
    ctx.setTransform(this.zoom, 0, 0, this.zoom, this.panX, this.panY);
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  _canvasPos(e) {
    const r = this._canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  _handleWheel(e) {
    e.preventDefault();
    const { x: sx, y: sy } = this._canvasPos(e);
    const factor  = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    const newZoom = Math.min(20, Math.max(0.05, this.zoom * factor));
    // Zoom around cursor position
    this.panX = sx - (sx - this.panX) * (newZoom / this.zoom);
    this.panY = sy - (sy - this.panY) * (newZoom / this.zoom);
    this.zoom = newZoom;
  }

  _handleMouseDown(e) {
    // Middle mouse or Space+left = pan
    if (e.button === 1 || (e.button === 0 && this._spaceDown)) {
      this._panning  = true;
      this._panStart = { x: e.clientX - this.panX, y: e.clientY - this.panY };
      e.preventDefault();
      return;
    }
    if (e.button === 0 && this.activeTool) {
      const { x: sx, y: sy } = this._canvasPos(e);
      this.activeTool.onMouseDown?.(this.screenToWorld(sx, sy), e);
    }
  }

  _handleMouseMove(e) {
    if (this._panning && this._panStart) {
      this.panX = e.clientX - this._panStart.x;
      this.panY = e.clientY - this._panStart.y;
      return;
    }
    if (this.activeTool) {
      const { x: sx, y: sy } = this._canvasPos(e);
      this.activeTool.onMouseMove?.(this.screenToWorld(sx, sy), e);
    }
  }

  _handleMouseUp(e) {
    if (this._panning) {
      this._panning  = false;
      this._panStart = null;
      return;
    }
    if (e.button === 0 && this.activeTool) {
      const { x: sx, y: sy } = this._canvasPos(e);
      this.activeTool.onMouseUp?.(this.screenToWorld(sx, sy), e);
    }
  }

  _handleDblClick(e) {
    if (this.activeTool?.onDblClick) {
      const { x: sx, y: sy } = this._canvasPos(e);
      this.activeTool.onDblClick(this.screenToWorld(sx, sy), e);
    }
  }

  _handleKeyDown(e) {
    if (e.code === 'Space') {
      this._spaceDown = true;
      e.preventDefault();
    }
    this.activeTool?.onKeyDown?.(e);
  }

  _handleKeyUp(e) {
    if (e.code === 'Space') this._spaceDown = false;
  }
}
