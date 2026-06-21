/**
 * Quantise / dequantise per-vertex offsets to int16, using per-mesh local
 * bounds so we exploit the full int16 range.
 *
 *   q = round(value / scale)       where scale = bound / 32767
 *   value ≈ q · scale
 *
 * Storing `bounds` (the original max-abs delta) alongside the int16 buffer
 * lets the runtime reconstruct values without losing relative dynamic range
 * regardless of how small or large the source mesh is.
 */

export interface OffsetBounds {
  /** Maximum absolute x-offset across all keyframes / vertices in this track. */
  x: number;
  /** Maximum absolute y-offset. */
  y: number;
}

export interface QuantizedOffsets {
  data: Int16Array;
  bounds: OffsetBounds;
}

const INT16_MAX = 32767;

/** Compute per-axis max-abs over a packed `[dx,dy]·N` float input. */
export function computeOffsetBounds(values: ArrayLike<number>): OffsetBounds {
  let mx = 0;
  let my = 0;
  for (let i = 0; i < values.length; i += 2) {
    const ax = Math.abs(values[i] ?? 0);
    const ay = Math.abs(values[i + 1] ?? 0);
    if (ax > mx) mx = ax;
    if (ay > my) my = ay;
  }
  return { x: mx || 1, y: my || 1 };
}

/** Quantise float [dx, dy] pairs to int16 using `bounds` (computed if omitted). */
export function quantizeOffsets(
  values: ArrayLike<number>,
  bounds?: OffsetBounds,
): QuantizedOffsets {
  const b = bounds ?? computeOffsetBounds(values);
  const sx = INT16_MAX / b.x;
  const sy = INT16_MAX / b.y;
  const out = new Int16Array(values.length);
  for (let i = 0; i < values.length; i += 2) {
    out[i] = clampI16(Math.round((values[i] ?? 0) * sx));
    out[i + 1] = clampI16(Math.round((values[i + 1] ?? 0) * sy));
  }
  return { data: out, bounds: b };
}

/** Dequantise back to floats — inverse of `quantizeOffsets`. */
export function dequantizeOffsets(
  q: QuantizedOffsets,
  out?: Float32Array,
): Float32Array {
  const dst = out ?? new Float32Array(q.data.length);
  const sx = q.bounds.x / INT16_MAX;
  const sy = q.bounds.y / INT16_MAX;
  for (let i = 0; i < q.data.length; i += 2) {
    dst[i] = q.data[i]! * sx;
    dst[i + 1] = q.data[i + 1]! * sy;
  }
  return dst;
}

/** Single-pair scalar variant useful at sample time. */
export function dequantizePair(
  qx: number,
  qy: number,
  bounds: OffsetBounds,
): [number, number] {
  return [(qx * bounds.x) / INT16_MAX, (qy * bounds.y) / INT16_MAX];
}

/** Per-axis scale factors so callers can avoid the divide in hot paths. */
export function offsetScale(bounds: OffsetBounds): { x: number; y: number } {
  return { x: bounds.x / INT16_MAX, y: bounds.y / INT16_MAX };
}

function clampI16(v: number): number {
  if (v > INT16_MAX) return INT16_MAX;
  if (v < -INT16_MAX) return -INT16_MAX;
  return v | 0;
}
