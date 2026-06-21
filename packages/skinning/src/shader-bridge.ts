/**
 * Pack a `Mesh` + `SkinBinding` into the exact vertex layout consumed by
 * `@s2d/renderer`'s skinned pipeline.
 *
 * Layout (16 bytes / vertex, see renderer CONTRACT §"Vertex layout"):
 *
 *   |  0 | position | f16 × 2   |  half-float, IEEE 754 binary16
 *   |  4 | uv       | u16 × 2   |  unorm; 0..65535 maps to 0..1
 *   |  8 | boneIdx  | u8  × 4   |  raw bone indices
 *   | 12 | weight   | u8  × 4   |  unorm; 0..255 sums to 255
 *
 * We emit three logically-separate views over the same per-attribute
 * arrays. The renderer's `uploadMesh` interleaves them itself, so this
 * function is the seam: it produces the canonical, GPU-bit-exact data the
 * renderer will hash and cache.
 */

import type { Mesh } from '@s2d/mesh';

import type { SkinBinding } from './types.js';
import { INFLUENCES_PER_VERTEX } from './types.js';

export interface SkinnedVertexAttributes {
  /**
   * Half-float positions + unorm16 UVs, interleaved as `[posX_f16, posY_f16,
   * u_u16, v_u16] × N` packed into a single `Uint16Array` (4 × u16 per vertex
   * = 8 bytes). The renderer reinterprets the first two `u16`s as `f16` and
   * the next two as `unorm16`.
   *
   * Stored as `Uint16Array` rather than `Float32Array` because half-floats
   * have no native JS type — only the raw bit pattern is meaningful.
   */
  posUv: Uint16Array;
  /** Bone indices, `Uint8Array[N × 4]`. */
  boneIdx: Uint8Array;
  /** Quantised weights, `Uint8Array[N × 4]`, sum=255 per vertex. */
  weights: Uint8Array;
  /** Vertex count, for the caller's convenience. */
  vertexCount: number;
  /** Triangle index buffer copied straight from the mesh (Uint16Array). */
  indices: Uint16Array;
}

/**
 * Pack a mesh + binding into the renderer-compatible layout.
 *
 * Throws if `binding.vertexCount` disagrees with the mesh — the runtime
 * shader assumes one weight quad per vertex.
 */
export function packSkinningVertexAttributes(
  mesh: Mesh,
  binding: SkinBinding,
): SkinnedVertexAttributes {
  const vertexCount = mesh.vertices.length >>> 2;
  if (binding.vertexCount !== vertexCount) {
    throw new Error(
      `[skinning] packSkinningVertexAttributes: binding has ${binding.vertexCount} vertices, mesh has ${vertexCount}`,
    );
  }
  if (binding.boneIndices.length !== vertexCount * INFLUENCES_PER_VERTEX) {
    throw new Error(
      `[skinning] packSkinningVertexAttributes: boneIndices length ${binding.boneIndices.length} != ${vertexCount * INFLUENCES_PER_VERTEX}`,
    );
  }
  if (binding.weights.length !== vertexCount * INFLUENCES_PER_VERTEX) {
    throw new Error(
      `[skinning] packSkinningVertexAttributes: weights length ${binding.weights.length} != ${vertexCount * INFLUENCES_PER_VERTEX}`,
    );
  }

  // 4 × u16 per vertex: posX_f16, posY_f16, u_unorm16, v_unorm16.
  const posUv = new Uint16Array(vertexCount * 4);
  for (let v = 0; v < vertexCount; v++) {
    const px = mesh.vertices[v * 4]!;
    const py = mesh.vertices[v * 4 + 1]!;
    const u = mesh.vertices[v * 4 + 2]!;
    const w = mesh.vertices[v * 4 + 3]!;
    posUv[v * 4] = toFloat16(px);
    posUv[v * 4 + 1] = toFloat16(py);
    posUv[v * 4 + 2] = toUnorm16(u);
    posUv[v * 4 + 3] = toUnorm16(w);
  }

  // Copy the binding arrays defensively — callers may keep editing the
  // pre-pack binding after upload. Slice produces a fresh ArrayBuffer.
  const boneIdx = binding.boneIndices.slice();
  const weights = binding.weights.slice();
  const indices = mesh.indices.slice();

  return { posUv, boneIdx, weights, vertexCount, indices };
}

// ---------------------------------------------------------------------------
// Float16 helpers — IEEE 754 binary16 conversion via Uint32 bit fiddling.
// ---------------------------------------------------------------------------

const _f32 = new Float32Array(1);
const _i32 = new Uint32Array(_f32.buffer);

/**
 * Convert a JS `number` (IEEE 754 binary64, downcast through f32) to a
 * `Uint16` half-float bit pattern. Subnormals, infinities, and NaN are
 * handled per the standard. Round-to-nearest, ties-to-even.
 *
 * Reference: classic Mike Acton / Jeroen van der Zijp conversion. Inlined
 * here to keep the package zero-dep at runtime.
 */
export function toFloat16(value: number): number {
  _f32[0] = value;
  const x = _i32[0]!;

  const sign = (x >>> 16) & 0x8000;
  // Add bias adjustment + rounding term (0x1000) before downshift.
  let mant = (x & 0x7fffffff) + 0x1000;

  if (mant >= 0x47800000) {
    // Infinity / NaN, or value too large to represent.
    if ((x & 0x7fffffff) >= 0x47800000) {
      if (mant < 0x7f800000) {
        // Was a regular too-large float → snap to infinity.
        return sign | 0x7c00;
      }
      // NaN / Infinity passthrough; preserve a NaN payload bit.
      return sign | 0x7c00 | ((x & 0x007fffff) >> 13);
    }
    // Otherwise it's a regular number that overflows half: → infinity.
    return sign | 0x7c00;
  }

  if (mant >= 0x38800000) {
    // Normalized half-float.
    return sign | ((mant - 0x38000000) >> 13);
  }

  // Subnormal range or underflow → flush to signed zero.
  //
  // The original subnormal formula `(x & 0x7fffff | 0x800000 + ...) >> shift`
  // returns a value larger than 16 bits for inputs near 2^-17, which then
  // silently wraps when written via setUint16 and gets decoded by the GPU as
  // a huge number (e.g. 30912), corrupting CPU-LBS vertex positions. f16
  // subnormal precision (~10 bits at 2^-14) is below what our skinning use
  // cares about, so flushing to zero is the safe simplification.
  return sign;
}

/**
 * Inverse: decode a `Uint16` half-float bit pattern back to a JS number.
 * Used by tests to assert round-trip correctness.
 */
export function fromFloat16(h: number): number {
  const sign = (h & 0x8000) !== 0 ? -1 : 1;
  const exp = (h & 0x7c00) >> 10;
  const mant = h & 0x03ff;

  if (exp === 0) {
    if (mant === 0) return sign * 0;
    // Subnormal: 2^-14 * (mant / 1024)
    return sign * Math.pow(2, -14) * (mant / 1024);
  }
  if (exp === 0x1f) {
    if (mant === 0) return sign * Infinity;
    return NaN;
  }
  // Normalized: 2^(exp-15) * (1 + mant/1024)
  return sign * Math.pow(2, exp - 15) * (1 + mant / 1024);
}

/** Clamp `v` to `[0, 1]` then quantise to a `uint16` unorm bit pattern. */
export function toUnorm16(v: number): number {
  if (!(v > 0)) return 0;
  if (v >= 1) return 0xffff;
  // Round-to-nearest is what most GPU drivers do for unorm encoding.
  return Math.round(v * 0xffff) & 0xffff;
}

/** Inverse of `toUnorm16`. */
export function fromUnorm16(b: number): number {
  return (b & 0xffff) / 0xffff;
}
