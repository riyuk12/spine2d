/**
 * Quantization helpers for the .s2d binary format.
 *
 * Each animated property maps to a fixed numeric range; values within that
 * range are squeezed into a signed int16 so a keyframe fits in 8 logical
 * bytes (uint16 time + 4×int16 value + 2×int8 tangent_in + 2×int8 tangent_out
 * + uint8 interp + 1 pad = 16 bytes laid out, ~8 bytes payload).
 *
 * If/when @s2d/math grows a generic `quantizeFloatToInt16` helper, swap the
 * locally defined implementation here for the shared one — the property
 * tables below stay in this package because they describe the file format,
 * not generic math.
 */

import type { BoneProperty } from './types.js';

// ─── Generic int16 quantization ───────────────────────────────────────────

export const I16_MIN = -32768;
export const I16_MAX = 32767;

/** Quantize a float in [min..max] to int16. Clamps out-of-range values. */
export function quantizeI16(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = value < min ? min : value > max ? max : value;
  const t = (clamped - min) / (max - min); // 0..1
  return Math.round(t * (I16_MAX - I16_MIN) + I16_MIN);
}

export function dequantizeI16(q: number, min: number, max: number): number {
  const t = ((q | 0) - I16_MIN) / (I16_MAX - I16_MIN);
  return t * (max - min) + min;
}

// ─── Tangent (int8) — always normalized -1..1 ─────────────────────────────

export function quantizeI8Tangent(t: number): number {
  if (!Number.isFinite(t)) return 0;
  const clamped = t < -1 ? -1 : t > 1 ? 1 : t;
  return Math.round(clamped * 127);
}

export function dequantizeI8Tangent(t: number): number {
  return (t | 0) / 127;
}

// ─── Property-specific ranges ─────────────────────────────────────────────
//
// These are stable across all schema versions; changing them is a breaking
// format change requiring a Header.version bump + migration.

export interface PropertyRange {
  min: number;
  max: number;
  /** Per-channel min/max override (defaults to scalar). */
  channelMin?: readonly number[];
  channelMax?: readonly number[];
}

export const ROTATION_RANGE: PropertyRange = {
  min: -Math.PI,
  max: Math.PI,
};

export const SCALE_RANGE: PropertyRange = {
  min: 0,
  max: 8,
};

/** Position uses the canvas extent — caller supplies it. */
export function positionRange(canvas: { width: number; height: number }): PropertyRange {
  const m = Math.max(canvas.width, canvas.height);
  return { min: -m, max: m };
}

/** Vertex deform deltas — quarter-canvas radius max. */
export function deformRange(canvas: { width: number; height: number }): PropertyRange {
  const m = Math.max(canvas.width, canvas.height) * 0.25;
  return { min: -m, max: m };
}

// ─── Time quantization ────────────────────────────────────────────────────

/** Max representable keyframe time in milliseconds. */
export const MAX_KEYFRAME_TIME_MS = 0xffff; // 65535 ms = ~65.5 s

/** Convert seconds → quantized ms uint16. Throws if out of range. */
export function quantizeTime(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds < 0) {
    throw new RangeError(`quantizeTime: invalid time ${seconds}`);
  }
  const ms = Math.round(seconds * 1000);
  if (ms > MAX_KEYFRAME_TIME_MS) {
    throw new RangeError(
      `quantizeTime: ${seconds}s exceeds clip limit of ${MAX_KEYFRAME_TIME_MS}ms`,
    );
  }
  return ms;
}

export function dequantizeTime(ms: number): number {
  return ms / 1000;
}

// ─── Dispatcher ───────────────────────────────────────────────────────────

export function rangeForBoneProperty(
  property: BoneProperty,
  canvas: { width: number; height: number },
): PropertyRange {
  switch (property) {
    case 'translate':
      return positionRange(canvas);
    case 'rotate':
      return ROTATION_RANGE;
    case 'scale':
      return SCALE_RANGE;
  }
}

/** Quantize an arbitrary-length channel array into a fixed-4-channel Int16Array. */
export function quantizeChannels(
  values: ArrayLike<number>,
  range: PropertyRange,
): Int16Array {
  const out = new Int16Array(4);
  const len = Math.min(values.length, 4);
  for (let i = 0; i < len; i++) {
    const min = range.channelMin?.[i] ?? range.min;
    const max = range.channelMax?.[i] ?? range.max;
    out[i] = quantizeI16(values[i] as number, min, max);
  }
  return out;
}

export function dequantizeChannels(
  q: ArrayLike<number>,
  range: PropertyRange,
  channelCount = 4,
): Float32Array {
  const out = new Float32Array(channelCount);
  for (let i = 0; i < channelCount; i++) {
    const min = range.channelMin?.[i] ?? range.min;
    const max = range.channelMax?.[i] ?? range.max;
    out[i] = dequantizeI16(q[i] as number, min, max);
  }
  return out;
}

// ─── Color helpers ────────────────────────────────────────────────────────

export function packColorRGBA(r: number, g: number, b: number, a: number): number {
  const c = (x: number): number => {
    const v = x < 0 ? 0 : x > 1 ? 1 : x;
    return Math.round(v * 255) & 0xff;
  };
  // Stored as 0xAABBGGRR for little-endian-friendly upload.
  return (c(a) << 24) | (c(b) << 16) | (c(g) << 8) | c(r);
}

export function unpackColorRGBA(packed: number): {
  r: number;
  g: number;
  b: number;
  a: number;
} {
  return {
    r: (packed & 0xff) / 255,
    g: ((packed >>> 8) & 0xff) / 255,
    b: ((packed >>> 16) & 0xff) / 255,
    a: ((packed >>> 24) & 0xff) / 255,
  };
}
