/**
 * BatchBuilder — fuses DrawCommands into the minimum number of GPU calls.
 *
 * Strategy:
 *   1. Sort commands by (sortKey, pipeline, atlasId, blendMode).
 *      Sort key dominates so z-order is preserved across batchable runs.
 *   2. Walk the sorted list, opening a new BatchInfo whenever
 *      (pipeline, atlasId, blendMode) changes. Within a batch we still
 *      preserve per-command sort order, so the indirect buffer ends up
 *      with N records that the GPU executes in order.
 *
 * Zero per-frame allocation: all backing storage is pre-allocated in the
 * constructor and grown only when capacity is exceeded.
 *
 * Output:
 *   - `batches[0..batchCount]` — per-batch metadata, ready to encode.
 *   - `indirect` — packed `drawIndexedIndirect` records (5×u32 each):
 *        [indexCount, instanceCount=1, firstIndex, baseVertex=0, firstInstance]
 *     `firstInstance` is overloaded to carry the bone-base offset so the
 *     vertex shader can compute its bone matrix row without a uniform update.
 */

import {
  SPRITE_VERTEX_STRIDE,
  VERTEX_STRIDE,
  type BatchInfo,
  type BlendMode,
  type DrawCommand,
  type PipelineKind,
} from './types.js';

/** Bytes per vertex for each pipeline (debug-line = 12). */
function pipelineStride(p: PipelineKind): number {
  if (p === 'sprite') return SPRITE_VERTEX_STRIDE;
  if (p === 'skinned') return VERTEX_STRIDE;
  return 12; // debug-line
}

/** Size of one `drawIndexedIndirect` record in u32s. */
export const INDIRECT_STRIDE_U32 = 5;

/** Default capacities — grown lazily but oversized to avoid common growths. */
const DEFAULT_BATCH_CAPACITY = 64;
const DEFAULT_DRAW_CAPACITY = 1024;

export class BatchBuilder {
  /** Filled-in batch records, valid for indices [0, batchCount). */
  batches: BatchInfo[];
  batchCount = 0;

  /** Packed drawIndexedIndirect records. */
  indirect: Uint32Array;

  /**
   * Per-draw scratch order: index into the source command array, sorted
   * by the batching key. Avoids touching the source array.
   */
  private _order: Uint32Array;

  /** Pre-computed 32-bit sort keys parallel to `_order`. */
  private _keys: Float64Array;

  constructor(
    initialBatchCapacity = DEFAULT_BATCH_CAPACITY,
    initialDrawCapacity = DEFAULT_DRAW_CAPACITY,
  ) {
    this.batches = new Array(initialBatchCapacity);
    for (let i = 0; i < initialBatchCapacity; i++) {
      this.batches[i] = makeEmptyBatch();
    }
    this.indirect = new Uint32Array(initialDrawCapacity * INDIRECT_STRIDE_U32);
    this._order = new Uint32Array(initialDrawCapacity);
    this._keys = new Float64Array(initialDrawCapacity);
  }

  /**
   * Consume a flat list of draw commands and produce batches.
   *
   * `commands` may be over-sized — only the first `count` entries are read.
   */
  build(commands: readonly DrawCommand[], count: number): void {
    this.batchCount = 0;

    if (count === 0) return;

    this._ensureDrawCapacity(count);

    // Build sort keys. We pack as a 64-bit float because JS bitwise is i32.
    //
    // Key layout (high → low bits, packed into a double's safe-integer range):
    //   sortKey   : 24 bits (signed, biased)
    //   pipeline  :  2 bits
    //   blend     :  2 bits
    //   atlas     : 16 bits
    //   <- 44 bits → fits comfortably under 2^53.
    //
    // The packing multiplier must keep the result < 2^53 even for the largest
    // sortKey, so we shift `skBiased` left by exactly 20 bits (= pip(2) + bm(2)
    // + atlas(16)). The previous implementation used 2^32, which pushed the
    // key into the 2^55..2^56 range and silently lost the low atlas/blend bits
    // to double precision — making atlas changes invisible to the sort.
    const SUBKEY_SHIFT = 0x100000; // 2^20
    for (let i = 0; i < count; i++) {
      const c = commands[i]!;
      // Bias sortKey to positive range; clamp to 24-bit signed.
      const sk = Math.max(-(1 << 23), Math.min((1 << 23) - 1, c.sortKey | 0));
      const skBiased = sk + (1 << 23); // 0 .. 2^24 - 1
      const pip = pipelineRank(c.pipeline); // 0..3
      const bm = blendRank(c.blendMode); // 0..3
      const atlas = c.atlasId & 0xffff;

      this._keys[i] =
        skBiased * SUBKEY_SHIFT + (pip << 18) + (bm << 16) + atlas;
      this._order[i] = i;
    }

    // Sort `_order` by `_keys`. We sort indices and use a JS Array view so
    // we can pass a comparator; the indices are small enough that this is
    // fine for our 100-element budget. For larger N consider a radix sort.
    sortIndicesByKey(this._order, this._keys, count);

    // Walk sorted order, opening batches whenever the key prefix changes.
    let prevPipeline: PipelineKind | null = null;
    let prevAtlas = -1;
    let prevBlend: BlendMode | null = null;
    let current: BatchInfo | null = null;
    let indirectWriteIdx = 0;

    for (let i = 0; i < count; i++) {
      const idx = this._order[i]!;
      const c = commands[idx]!;

      const sameBatch =
        current !== null &&
        c.pipeline === prevPipeline &&
        c.atlasId === prevAtlas &&
        c.blendMode === prevBlend;

      if (!sameBatch) {
        // Flush previous (just bookkeeping; it's already in `batches`).
        current = this._openBatch(c.pipeline, c.atlasId, c.blendMode, indirectWriteIdx, c.indexOffset);
        prevPipeline = c.pipeline;
        prevAtlas = c.atlasId;
        prevBlend = c.blendMode;
      }

      // Append an indirect record.
      const off = indirectWriteIdx * INDIRECT_STRIDE_U32;
      const stride = pipelineStride(c.pipeline);
      // vertexOffset is in BYTES; baseVertex is in vertex-stride units.
      // WebGPU honors baseVertex through `drawIndexedIndirect`. WebGL2 in
      // its default codepath does not — backends that lack baseVertex must
      // either patch indices at upload time or stash the offset in a
      // dedicated uniform. The WebGL2 backend treats `boneBase` as a fall-
      // back location for skinned uploads.
      const baseVertex = stride > 0 ? (c.vertexOffset / stride) | 0 : 0;
      // CRITICAL: firstInstance MUST be 0 in indirect draws unless the
      // device has the 'indirect-first-instance' feature enabled. Setting
      // it to anything else (e.g. boneBase) causes the WebGPU validation
      // layer to silently drop the entire draw call with no console error
      // — produces zero pixels even though all upstream data is correct.
      // The shader doesn't use @builtin(instance_index) anyway; bone offsets
      // are encoded directly in the vertex's boneIdx attribute.
      this.indirect[off + 0] = c.indexCount;
      this.indirect[off + 1] = 1; // instanceCount
      this.indirect[off + 2] = c.indexOffset; // firstIndex
      this.indirect[off + 3] = baseVertex; // baseVertex
      this.indirect[off + 4] = 0; // firstInstance — MUST be 0 (see comment above)

      current!.drawCount++;
      current!.totalIndexCount += c.indexCount;
      indirectWriteIdx++;
    }
  }

  private _openBatch(
    pipeline: PipelineKind,
    atlasId: number,
    blendMode: BlendMode,
    indirectOffset: number,
    firstIndex: number,
  ): BatchInfo {
    if (this.batchCount >= this.batches.length) {
      const grow = this.batches.length * 2;
      for (let i = this.batches.length; i < grow; i++) {
        this.batches.push(makeEmptyBatch());
      }
    }
    const b = this.batches[this.batchCount]!;
    b.pipeline = pipeline;
    b.atlasId = atlasId;
    b.blendMode = blendMode;
    b.drawCount = 0;
    b.indirectOffset = indirectOffset;
    b.firstIndex = firstIndex;
    b.totalIndexCount = 0;
    this.batchCount++;
    return b;
  }

  private _ensureDrawCapacity(n: number): void {
    if (n <= this._order.length) return;
    let cap = this._order.length;
    while (cap < n) cap *= 2;
    this._order = new Uint32Array(cap);
    this._keys = new Float64Array(cap);
    this.indirect = new Uint32Array(cap * INDIRECT_STRIDE_U32);
  }
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                           */
/* ------------------------------------------------------------------ */

function makeEmptyBatch(): BatchInfo {
  return {
    pipeline: 'skinned',
    atlasId: -1,
    blendMode: 'normal',
    drawCount: 0,
    indirectOffset: 0,
    firstIndex: 0,
    totalIndexCount: 0,
  };
}

export function pipelineRank(p: PipelineKind): number {
  switch (p) {
    case 'sprite':
      return 0;
    case 'skinned':
      return 1;
    case 'debug-line':
      return 2;
    default:
      return 3;
  }
}

export function blendRank(b: BlendMode): number {
  switch (b) {
    case 'normal':
      return 0;
    case 'additive':
      return 1;
    case 'multiply':
      return 2;
    case 'screen':
      return 3;
    default:
      return 0;
  }
}

/**
 * In-place sort of `indices[0..count)` by `keys[indices[i]]` ascending.
 * Uses a wrapped typed-array slice + Array.prototype.sort so we avoid
 * implementing a custom sorter; the wrapper allocation is one-time
 * per `build()` call, which is acceptable.
 *
 * For zero-alloc steady-state we'd want an in-place insertion sort
 * (great for the small N=100 budget). That optimization is deferred.
 */
function sortIndicesByKey(indices: Uint32Array, keys: Float64Array, count: number): void {
  // Insertion sort: O(n^2) worst case but ~O(n) on already-sorted input,
  // and zero allocation. For N ≤ ~256 this beats Array.prototype.sort on
  // typed-array slices.
  for (let i = 1; i < count; i++) {
    const idx = indices[i]!;
    const key = keys[idx]!;
    let j = i - 1;
    while (j >= 0 && keys[indices[j]!]! > key) {
      indices[j + 1] = indices[j]!;
      j--;
    }
    indices[j + 1] = idx;
  }
}
