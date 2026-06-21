/**
 * Dev-only HUD overlay — FPS, frame time, draw-call count.
 *
 * Renders to an absolutely-positioned `<canvas>` placed over the WebGPU
 * canvas. Uses Canvas 2D so it has zero GPU cost and doesn't perturb the
 * WebGPU command queue. Off in production by default — only construct
 * the HUD if you actually want it.
 *
 * Usage:
 *   const hud = new DevHUD(parentEl);
 *   // each frame, after drawScene:
 *   hud.frame({ frameMs, drawCalls, batches });
 */

export interface FrameStats {
  frameMs: number;
  drawCalls: number;
  batches: number;
}

export class DevHUD {
  readonly canvas: HTMLCanvasElement;
  private readonly _ctx: CanvasRenderingContext2D;
  private readonly _samples: Float32Array;
  private _writeIdx = 0;
  private _filled = 0;
  private _lastDraw = 0;

  constructor(parent: HTMLElement, sampleCount = 60) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 180;
    this.canvas.height = 70;
    Object.assign(this.canvas.style, {
      position: 'absolute',
      top: '8px',
      left: '8px',
      pointerEvents: 'none',
      zIndex: '9999',
      background: 'rgba(0,0,0,0.55)',
      borderRadius: '4px',
      font: '11px ui-monospace, monospace',
    } satisfies Partial<CSSStyleDeclaration>);
    parent.appendChild(this.canvas);

    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('[dev-hud] could not get 2D context');
    this._ctx = ctx;
    this._samples = new Float32Array(sampleCount);
  }

  frame(stats: FrameStats): void {
    // Push sample.
    this._samples[this._writeIdx] = stats.frameMs;
    this._writeIdx = (this._writeIdx + 1) % this._samples.length;
    if (this._filled < this._samples.length) this._filled++;

    // Only redraw at ~30Hz to avoid HUD itself dominating CPU.
    const now = performance.now();
    if (now - this._lastDraw < 33) return;
    this._lastDraw = now;

    const c = this._ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    c.clearRect(0, 0, w, h);

    // Stats text.
    const avg = this._avg();
    const fps = avg > 0 ? 1000 / avg : 0;
    c.fillStyle = '#9ef';
    c.font = '12px ui-monospace, monospace';
    c.fillText(`${fps.toFixed(0)} fps  ${avg.toFixed(2)} ms`, 6, 14);
    c.fillStyle = '#cdd';
    c.fillText(`${stats.drawCalls} draws / ${stats.batches} batches`, 6, 28);

    // Tiny frame-time graph.
    const gx = 6;
    const gy = 38;
    const gw = w - 12;
    const gh = h - gy - 6;
    c.strokeStyle = '#234';
    c.strokeRect(gx, gy, gw, gh);
    c.beginPath();
    const max = 33; // ms scale — 33ms (~30fps) is the top of the chart
    const n = this._filled;
    for (let i = 0; i < n; i++) {
      const idx = (this._writeIdx + i) % this._samples.length;
      const t = this._samples[idx]!;
      const x = gx + (i / Math.max(1, n - 1)) * gw;
      const y = gy + gh - Math.min(1, t / max) * gh;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.strokeStyle = '#9fc';
    c.stroke();

    // 16.67ms (60fps) marker.
    const yMark = gy + gh - (16.67 / max) * gh;
    c.strokeStyle = '#fa5';
    c.beginPath();
    c.moveTo(gx, yMark);
    c.lineTo(gx + gw, yMark);
    c.stroke();
  }

  private _avg(): number {
    if (this._filled === 0) return 0;
    let sum = 0;
    for (let i = 0; i < this._filled; i++) sum += this._samples[i]!;
    return sum / this._filled;
  }

  destroy(): void {
    this.canvas.remove();
  }
}
