/**
 * Curve editor — canvas rendering of bezier interpolation curves.
 *
 * For each pair of adjacent keyframes we either:
 *   - draw a horizontal-then-step line (stepped)
 *   - draw a straight line (linear)
 *   - sample the cubic bezier once per pixel of x-extent and `lineTo` each
 *     sample (bezier)
 *
 * Tangent handles for the currently-selected keyframe are drawn as small
 * circles connected by faint lines to the keyframe.
 */

import type { KeyframeDoc } from '@s2d/document';
import { timeToPx, type Viewport } from './viewport.js';

export interface CurveTheme {
  curveStroke: string;
  selectedCurveStroke: string;
  handleFill: string;
  handleStroke: string;
  axis: string;
  gridLine: string;
  text: string;
}

export interface CurveViewport extends Viewport {
  /** Value range mapped to the canvas vertical extent (top→bottom). */
  valueMin: number;
  valueMax: number;
  /** Canvas height in CSS pixels. */
  height: number;
}

/** Map a value to a Y pixel; inverted because canvas Y grows downward. */
export function valueToPx(viewport: CurveViewport, value: number): number {
  const { valueMin, valueMax, height } = viewport;
  if (valueMax === valueMin) return height / 2;
  const t = (value - valueMin) / (valueMax - valueMin);
  return height - t * height;
}

/** Inverse of valueToPx — useful for handle dragging. */
export function pxToValue(viewport: CurveViewport, px: number): number {
  const { valueMin, valueMax, height } = viewport;
  if (height === 0) return valueMin;
  const t = 1 - px / height;
  return valueMin + t * (valueMax - valueMin);
}

/** Evaluate a unit cubic bezier with control points P0=(0,0) P1 P2 P3=(1,1). */
export function cubicBezier(
  t: number,
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
): { x: number; y: number } {
  const u = 1 - t;
  // P0=(0,0) and P3=(1,1)
  const x = 3 * u * u * t * p1x + 3 * u * t * t * p2x + t * t * t;
  const y = 3 * u * u * t * p1y + 3 * u * t * t * p2y + t * t * t;
  return { x, y };
}

/**
 * Resolve a numeric value out of a KeyframeDoc.value (single number or
 * first element of a number[] — curves with vector values display only
 * their first axis, the editor picks the channel elsewhere).
 */
export function keyframeValueAsNumber(kf: KeyframeDoc): number {
  const v = kf.value;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (Array.isArray(v) && typeof v[0] === 'number') return v[0];
  return 0;
}

/** Sample the y-value of a bezier-eased segment at normalized t in [0,1]. */
export function sampleBezierSegment(
  t: number,
  outT: { dt: number; dv: number } | undefined,
  inT: { dt: number; dv: number } | undefined,
): { x: number; y: number } {
  const p1x = outT ? clamp01(outT.dt) : 0.42;
  const p1y = outT ? outT.dv : 0;
  const p2x = inT ? 1 - clamp01(inT.dt) : 0.58;
  const p2y = inT ? 1 + inT.dv : 1;
  return cubicBezier(t, p1x, p1y, p2x, p2y);
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/**
 * Sample a cubic-bezier-eased segment between two keyframes and return the
 * (time, value) screen-space points to draw with lineTo. The number of
 * samples is proportional to the pixel width — minimum 4.
 */
export function sampleSegmentPx(
  viewport: CurveViewport,
  k0: KeyframeDoc,
  k1: KeyframeDoc,
): Array<{ x: number; y: number }> {
  const x0 = timeToPx(viewport, k0.time);
  const x1 = timeToPx(viewport, k1.time);
  const v0 = keyframeValueAsNumber(k0);
  const v1 = keyframeValueAsNumber(k1);
  const dx = Math.max(1, Math.abs(x1 - x0));

  // Stepped: only emit two points (corner step).
  if (k0.interpolation === 'stepped') {
    return [
      { x: x0, y: valueToPx(viewport, v0) },
      { x: x1, y: valueToPx(viewport, v0) },
      { x: x1, y: valueToPx(viewport, v1) },
    ];
  }

  // Linear: just two points.
  if (k0.interpolation === 'linear') {
    return [
      { x: x0, y: valueToPx(viewport, v0) },
      { x: x1, y: valueToPx(viewport, v1) },
    ];
  }

  // Bezier: sample one point per pixel of x-extent, capped at 200.
  const steps = Math.min(200, Math.max(8, Math.floor(dx)));
  const out: Array<{ x: number; y: number }> = new Array(steps + 1);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const s = sampleBezierSegment(t, k0.outTangent, k1.inTangent);
    const x = x0 + (x1 - x0) * s.x;
    const v = v0 + (v1 - v0) * s.y;
    out[i] = { x, y: valueToPx(viewport, v) };
  }
  return out;
}

export interface CurveRenderRequest {
  ctx: CanvasRenderingContext2D;
  width: number;
  viewport: CurveViewport;
  /** Keyframes for ONE track, in time-sorted order. */
  keyframes: readonly KeyframeDoc[];
  /** IDs of selected keyframes — controls tangent-handle visibility. */
  selectedIds: ReadonlySet<string>;
  theme: CurveTheme;
}

export function renderCurve(req: CurveRenderRequest): void {
  const { ctx, width, viewport, keyframes, selectedIds, theme } = req;
  ctx.clearRect(0, 0, width, viewport.height);

  // Baseline grid: 5 horizontal lines.
  ctx.strokeStyle = theme.gridLine;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = (i / 4) * viewport.height;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  if (keyframes.length === 0) return;

  // Curve segments.
  ctx.strokeStyle = theme.curveStroke;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  const first = keyframes[0]!;
  ctx.moveTo(timeToPx(viewport, first.time), valueToPx(viewport, keyframeValueAsNumber(first)));
  for (let i = 0; i < keyframes.length - 1; i++) {
    const samples = sampleSegmentPx(viewport, keyframes[i]!, keyframes[i + 1]!);
    for (const s of samples) ctx.lineTo(s.x, s.y);
  }
  ctx.stroke();

  // Keyframe markers + tangent handles for selected ones.
  for (const kf of keyframes) {
    const cx = timeToPx(viewport, kf.time);
    const cy = valueToPx(viewport, keyframeValueAsNumber(kf));
    const selected = selectedIds.has(kf.id);
    ctx.fillStyle = selected ? theme.selectedCurveStroke : theme.handleFill;
    ctx.strokeStyle = theme.handleStroke;
    ctx.beginPath();
    ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (selected && kf.interpolation === 'bezier') {
      drawTangentHandles(ctx, cx, cy, kf, theme);
    }
  }
}

function drawTangentHandles(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  kf: KeyframeDoc,
  theme: CurveTheme,
): void {
  const HANDLE_LEN = 40; // px — purely visual; real geometry is normalized.
  const inT = kf.inTangent;
  const outT = kf.outTangent;
  ctx.save();
  ctx.strokeStyle = theme.handleStroke;
  ctx.fillStyle = theme.handleFill;
  ctx.lineWidth = 1;
  if (inT) {
    const hx = cx - HANDLE_LEN * inT.dt;
    const hy = cy + HANDLE_LEN * inT.dv;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(hx, hy);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(hx, hy, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  if (outT) {
    const hx = cx + HANDLE_LEN * outT.dt;
    const hy = cy - HANDLE_LEN * outT.dv;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(hx, hy);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(hx, hy, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
