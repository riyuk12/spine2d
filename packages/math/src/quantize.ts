/**
 * Fixed-point quantization helpers used by the .s2d binary format.
 *
 * All converters clamp inputs to the supplied range. The float<->int
 * pairs are not perfect inverses (precision loss is intentional) but
 * they round-trip a quantized value identically:
 *   const q = floatToInt16(v, lo, hi);
 *   q === floatToInt16(int16ToFloat(q, lo, hi), lo, hi); // true
 */

const INT16_MAX = 32767;
const INT16_MIN = -32768;
const INT8_MAX = 127;
const INT8_MIN = -128;
const UINT8_MAX = 255;

function clamp(v: number, lo: number, hi: number): number {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

/** Map v in [min, max] to a signed int16 (-32768..32767), clamping. */
export function floatToInt16(v: number, min: number, max: number): number {
  if (max === min) return 0;
  const t = (v - min) / (max - min);
  // Map [0,1] -> [-32768, 32767]
  const q = Math.round(t * (INT16_MAX - INT16_MIN) + INT16_MIN);
  return clamp(q, INT16_MIN, INT16_MAX) | 0;
}

export function int16ToFloat(i: number, min: number, max: number): number {
  const t = (i - INT16_MIN) / (INT16_MAX - INT16_MIN);
  return min + t * (max - min);
}

/** Map v in [min, max] to a signed int8 (-128..127). */
export function floatToInt8(v: number, min: number, max: number): number {
  if (max === min) return 0;
  const t = (v - min) / (max - min);
  const q = Math.round(t * (INT8_MAX - INT8_MIN) + INT8_MIN);
  return clamp(q, INT8_MIN, INT8_MAX) | 0;
}

export function int8ToFloat(i: number, min: number, max: number): number {
  const t = (i - INT8_MIN) / (INT8_MAX - INT8_MIN);
  return min + t * (max - min);
}

/** Map v in [min, max] to an unsigned uint8 (0..255). */
export function floatToUint8(v: number, min: number, max: number): number {
  if (max === min) return 0;
  const t = (v - min) / (max - min);
  const q = Math.round(t * UINT8_MAX);
  return clamp(q, 0, UINT8_MAX) | 0;
}

export function uint8ToFloat(i: number, min: number, max: number): number {
  return min + (i / UINT8_MAX) * (max - min);
}

/**
 * Quantize a vector of normalized weights so they sum to exactly 255 as uint8.
 *
 * Largest-Remainder algorithm: floor each scaled value, then distribute the
 * leftover units to the entries with the largest fractional remainders.
 *
 * Inputs should be >= 0. If the sum is zero, all-zero output is returned
 * with the first entry set to 255 (mass concentrated on bone 0) to keep the
 * skinning shader well-defined.
 */
export function quantizeNormalized(out: Uint8Array, weights: ArrayLike<number>): Uint8Array {
  const n = weights.length;
  if (n === 0) return out;

  let sum = 0;
  for (let i = 0; i < n; i++) {
    const w = weights[i] as number;
    sum += w > 0 ? w : 0;
  }
  if (sum === 0) {
    for (let i = 0; i < n; i++) out[i] = 0;
    out[0] = UINT8_MAX;
    return out;
  }

  const scaled = new Array<number>(n);
  const floors = new Array<number>(n);
  let used = 0;
  for (let i = 0; i < n; i++) {
    const w = weights[i] as number;
    const s = ((w > 0 ? w : 0) / sum) * UINT8_MAX;
    scaled[i] = s;
    const f = Math.floor(s);
    floors[i] = f;
    used += f;
  }
  let remainder = UINT8_MAX - used;
  // Sort indices by descending fractional part; distribute remainder.
  const idx = new Array<number>(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  idx.sort((a, b) => (scaled[b] as number) - (floors[b] as number) - ((scaled[a] as number) - (floors[a] as number)));
  for (let i = 0; i < n && remainder > 0; i++) {
    const j = idx[i] as number;
    floors[j] = (floors[j] as number) + 1;
    remainder--;
  }
  for (let i = 0; i < n; i++) {
    out[i] = floors[i] as number;
  }
  return out;
}
