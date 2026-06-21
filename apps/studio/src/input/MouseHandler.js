import { getCanvas } from '../gl/context.js';

/**
 * Manages the canvas view (pan/zoom) and dispatches mouse events
 * to the currently active tool/mode.
 */
export class MouseHandler {
  constructor() {
    this.panX = 0;
    this.panY = 0;
    this.zoom = 1;

    this._panning = false;
    this._lastMX = 0;
    this._lastMY = 0;
    this._spaceDown = false;

    /** Active tool handler object: { onMouseDown, onMouseMove, onMouseUp, onDblClick } */
    this.activeTool = null;

    this._bind();
  }

  /** Convert screen (canvas offset) coords to world coords */
  screenToWorld(sx, sy) {
    // world = (screen - pan) / zoom
    return {
      x: (sx - this.panX) / this.zoom,
      y: (sy - this.panY) / this.zoom,
    };
  }

  /** Convert world coords to screen coords */
  worldToScreen(wx, wy) {
    return {
      x: wx * this.zoom + this.panX,
      y: wy * this.zoom + this.panY,
    };
  }

  _bind() {
    const canvas = getCanvas();

    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      const mx = e.offsetX, my = e.offsetY;
      this.panX = mx - (mx - this.panX) * factor;
      this.panY = my - (my - this.panY) * factor;
      this.zoom = Math.max(0.05, Math.min(20, this.zoom * factor));
    }, { passive: false });

    canvas.addEventListener('mousedown', e => {
      if (e.button === 1 || (e.button === 0 && this._spaceDown)) {
        this._panning = true;
        this._lastMX = e.clientX;
        this._lastMY = e.clientY;
        e.preventDefault();
        return;
      }
      if (e.button === 0 && this.activeTool?.onMouseDown) {
        const w = this.screenToWorld(e.offsetX, e.offsetY);
        this.activeTool.onMouseDown(w, e);
      }
    });

    canvas.addEventListener('mousemove', e => {
      if (this._panning) {
        this.panX += e.clientX - this._lastMX;
        this.panY += e.clientY - this._lastMY;
        this._lastMX = e.clientX;
        this._lastMY = e.clientY;
        return;
      }
      if (this.activeTool?.onMouseMove) {
        const w = this.screenToWorld(e.offsetX, e.offsetY);
        this.activeTool.onMouseMove(w, e);
      }
    });

    window.addEventListener('mouseup', e => {
      if (this._panning) { this._panning = false; return; }
      if (e.button === 0 && this.activeTool?.onMouseUp) {
        const canvas = getCanvas();
        const rect = canvas.getBoundingClientRect();
        const w = this.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
        this.activeTool.onMouseUp(w, e);
      }
    });

    canvas.addEventListener('dblclick', e => {
      if (this.activeTool?.onDblClick) {
        const w = this.screenToWorld(e.offsetX, e.offsetY);
        this.activeTool.onDblClick(w, e);
      }
    });

    window.addEventListener('keydown', e => {
      if (e.code === 'Space') { this._spaceDown = true; e.preventDefault(); }
    });
    window.addEventListener('keyup', e => {
      if (e.code === 'Space') this._spaceDown = false;
    });
  }

  /** Center the view on a rect (x,y,w,h) in world space */
  fitRect(x, y, w, h) {
    const canvas = getCanvas();
    const cw = canvas.width, ch = canvas.height;
    const scaleX = cw / (w * 1.1);
    const scaleY = ch / (h * 1.1);
    this.zoom = Math.min(scaleX, scaleY);
    this.panX = cw / 2 - (x + w / 2) * this.zoom;
    this.panY = ch / 2 - (y + h / 2) * this.zoom;
  }
}
