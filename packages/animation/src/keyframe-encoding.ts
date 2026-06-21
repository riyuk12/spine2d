/**
 * Keyframe quantization for the .s2d binary format (PLAN §3).
 *
 * Encoding per keyframe (8 bytes total):
 *   - time:    uint16  (ms, 0..65535)
 *   - value:   int16 × N components, quantized to property-specific range
 *   - tangent: int8  × 2 (in/out — only meaningful for Interp.Bezier)
 *   - interp:  uint8  (TrackType-independent flags packed into 1 byte)
 *
 * The encoder/decoder pair is intended for the editor/export pipeline — not
 * for the runtime sampler, which still consumes decoded Float32 keyframes.
 * (The runtime would consume the int16 stream directly, decoding into a
 * scratch buffer; we leave that path for the @s2d/format and @s2d/runtime
 * packages.)
 */

import { Interp, type Keyframe, type Track } from './types.js';

/** Half-open property range: maps [min, max] to [-32768, 32767]. */
export interface PropertyRange {
  min: number;
  max: number;
}

export interface CompressedTrack {
  times: Uint16Array;
  /** Concatenated component values, N components per keyframe. */
  values: Int16Array;
  /** 2 components (in, out) per keyframe, both axes packed into int8. */
  tangents: Int8Array;
  /** One byte per keyframe — low 2 bits = Interp. */
  interp: Uint8Array;
  /** Number of value components per keyframe (1..4 for built-in track types). */
  componentCount: number;
  /** Range used for value quantization — needed for decompression. */
  range: PropertyRange;
}

/**
 * Compress a Track to int16/int8 quantized buffers.
 * Assumes all keyframes have identical value-component counts; uses
 * `keyframes[0].value.length` as the canonical component count.
 */
export function compressTrack(track: Track, range: PropertyRange): CompressedTrack {
  const keys = track.keyframes;
  const n = keys.length;
  const first = keys[0];
  const componentCount = first ? first.value.length : 0;

  const times = new Uint16Array(n);
  const values = new Int16Array(n * componentCount);
  const tangents = new Int8Array(n * 4); // [inX, inY, outX, outY] per key
  const interp = new Uint8Array(n);

  const span = range.max - range.min;
  const scale = span > 0 ? 65534 / span : 0; // map [min,max] -> [-32767,32767]

  for (let i = 0; i < n; i++) {
    const k = keys[i];
    if (k === undefined) continue;
    // Clamp time to uint16 (65.535s per clip per spec).
    const t = Math.round(k.time);
    times[i] = t < 0 ? 0 : t > 65535 ? 65535 : t;

    const v = k.value;
    for (let c = 0; c < componentCount; c++) {
      const raw = v[c] ?? 0;
      const q = Math.round((raw - range.min) * scale - 32767);
      values[i * componentCount + c] = clampI16(q);
    }

    interp[i] = k.interp & 0x03;

    const off = i * 4;
    if (k.interp === Interp.Bezier) {
      const o = k.tangentOut ?? [0.42, 0];
      const ii = k.tangentIn ?? [0.58, 1];
      tangents[off + 0] = quantTangent(o[0]);
      tangents[off + 1] = quantTangent(o[1]);
      tangents[off + 2] = quantTangent(ii[0]);
      tangents[off + 3] = quantTangent(ii[1]);
    } else {
      tangents[off + 0] = 0;
      tangents[off + 1] = 0;
      tangents[off + 2] = 0;
      tangents[off + 3] = 0;
    }
  }

  return { times, values, tangents, interp, componentCount, range };
}

/** Reverse of `compressTrack`. */
export function decompressTrack(c: CompressedTrack): Track['keyframes'] {
  const n = c.times.length;
  const span = c.range.max - c.range.min;
  const scale = span > 0 ? span / 65534 : 0;
  const keys: Keyframe[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const value = new Float32Array(c.componentCount);
    for (let k = 0; k < c.componentCount; k++) {
      const q = c.values[i * c.componentCount + k] ?? 0;
      value[k] = (q + 32767) * scale + c.range.min;
    }
    const interp = ((c.interp[i] ?? 0) & 0x03) as Interp;
    const off = i * 4;
    const out: [number, number] = [
      dequantTangent(c.tangents[off + 0] ?? 0),
      dequantTangent(c.tangents[off + 1] ?? 0),
    ];
    const inn: [number, number] = [
      dequantTangent(c.tangents[off + 2] ?? 0),
      dequantTangent(c.tangents[off + 3] ?? 0),
    ];
    const key: Keyframe = {
      time: c.times[i] ?? 0,
      value,
      interp,
    };
    if (interp === Interp.Bezier) {
      key.tangentOut = out;
      key.tangentIn = inn;
    }
    keys[i] = key;
  }
  return keys;
}

/**
 * Drop redundant keyframes: any interior keyframe whose value, if removed,
 * would be reconstructed by linear interpolation of its neighbours within
 * `epsilon` per component is discarded.
 *
 * Endpoints are always preserved. Operates in-place on `track.keyframes`.
 *
 * Bezier-eased keyframes are preserved if their interp != Linear/Stepped —
 * their easing curve is information the linear test cannot account for.
 */
export function dropRedundantKeyframes(track: Track, epsilon: number): number {
  const keys = track.keyframes;
  if (keys.length < 3) return 0;
  const kept: Keyframe[] = [];
  const first = keys[0];
  if (first === undefined) return 0;
  kept.push(first);

  // Forward scan: advance `next` as far as possible while every dropped
  // keyframe in [anchor+1 .. next-1] can be reconstructed by linear lerp
  // from anchor→next within `epsilon`. The previous implementation only
  // compared a single candidate against its immediate neighbours, so when
  // multiple consecutive keys were each individually within tolerance the
  // cumulative drop could exceed it (e.g. near the peak of a sine curve).
  let anchor = 0;
  while (anchor < keys.length - 1) {
    const a = keys[anchor];
    if (a === undefined) {
      anchor++;
      continue;
    }
    // Try the largest `next` such that all intermediate keys are linear/stepped
    // and within tolerance.
    let next = anchor + 1;
    while (next < keys.length - 1) {
      const candidate = keys[next + 1];
      if (candidate === undefined) break;
      // Any intermediate (anchor+1..next) that is not Linear/Stepped pins the
      // segment — bezier-eased keys carry curvature info we cannot drop.
      let pinnedByInterp = false;
      for (let i = anchor + 1; i <= next; i++) {
        const k = keys[i];
        if (k && k.interp !== Interp.Linear && k.interp !== Interp.Stepped) {
          pinnedByInterp = true;
          break;
        }
      }
      if (pinnedByInterp) break;
      // Verify every interior key in [anchor+1..next] is within epsilon of
      // the lerp from a → candidate.
      let withinTol = true;
      const span = candidate.time - a.time;
      const comp = a.value.length;
      for (let i = anchor + 1; i <= next && withinTol; i++) {
        const cur = keys[i];
        if (cur === undefined) continue;
        const tt = span > 0 ? (cur.time - a.time) / span : 0;
        for (let c = 0; c < comp; c++) {
          const va = a.value[c] ?? 0;
          const vb = candidate.value[c] ?? 0;
          const predicted = va + (vb - va) * tt;
          if (Math.abs((cur.value[c] ?? 0) - predicted) > epsilon) {
            withinTol = false;
            break;
          }
        }
      }
      if (!withinTol) break;
      next++;
    }
    // If anchor's immediate next is pinned by interp, we still drop nothing
    // there; keep `keys[anchor+1]` as the new anchor.
    if (next === anchor + 1) {
      const nk = keys[next];
      if (nk !== undefined) kept.push(nk);
      anchor = next;
    } else {
      const nk = keys[next];
      if (nk !== undefined) kept.push(nk);
      anchor = next;
    }
  }
  const dropped = keys.length - kept.length;
  track.keyframes = kept;
  return dropped;
}

function clampI16(v: number): number {
  return v < -32768 ? -32768 : v > 32767 ? 32767 : v | 0;
}

/** Tangents are in [0, 1] for X (CSS) and roughly [-1, 1] for Y (allow overshoot). */
function quantTangent(v: number): number {
  const q = Math.round(v * 127);
  return q < -128 ? -128 : q > 127 ? 127 : q;
}

function dequantTangent(v: number): number {
  return v / 127;
}
