/**
 * Unit tests for BatchBuilder.
 *
 * Coverage:
 *   - Empty input → zero batches.
 *   - Single command → one batch with one draw.
 *   - Same (pipeline, atlas, blend) → fused into one batch in order.
 *   - Different atlas / pipeline / blend → distinct batches.
 *   - sortKey orders commands across the scene.
 *   - Indirect buffer records carry (indexCount, instanceCount=1,
 *     firstIndex, baseVertex=0, boneBase).
 *   - Capacity growth doesn't drop data.
 */

import { describe, expect, it } from 'vitest';
import { BatchBuilder, INDIRECT_STRIDE_U32 } from '../batch-builder.js';
import type { DrawCommand } from '../types.js';

function cmd(over: Partial<DrawCommand>): DrawCommand {
  return {
    pipeline: 'skinned',
    atlasId: 1,
    blendMode: 'normal',
    vertexOffset: 0,
    indexOffset: 0,
    indexCount: 6,
    boneBase: 0,
    sortKey: 0,
    ...over,
  };
}

describe('BatchBuilder', () => {
  it('empty input → 0 batches', () => {
    const b = new BatchBuilder();
    b.build([], 0);
    expect(b.batchCount).toBe(0);
  });

  it('single command → 1 batch, 1 draw', () => {
    const b = new BatchBuilder();
    b.build([cmd({ indexCount: 12, boneBase: 7 })], 1);
    expect(b.batchCount).toBe(1);
    const batch = b.batches[0]!;
    expect(batch.drawCount).toBe(1);
    expect(batch.totalIndexCount).toBe(12);
    expect(batch.pipeline).toBe('skinned');
    expect(batch.atlasId).toBe(1);
    expect(batch.blendMode).toBe('normal');

    // Indirect record: [indexCount, 1, firstIndex, 0, boneBase]
    const ind = b.indirect;
    expect(ind[0]).toBe(12);
    expect(ind[1]).toBe(1);
    expect(ind[2]).toBe(0);
    expect(ind[3]).toBe(0);
    expect(ind[4]).toBe(7);
  });

  it('fuses commands with same pipeline+atlas+blend', () => {
    const b = new BatchBuilder();
    const cmds = [
      cmd({ indexCount: 3, sortKey: 0 }),
      cmd({ indexCount: 6, sortKey: 0 }),
      cmd({ indexCount: 9, sortKey: 0 }),
    ];
    b.build(cmds, 3);
    expect(b.batchCount).toBe(1);
    expect(b.batches[0]!.drawCount).toBe(3);
    expect(b.batches[0]!.totalIndexCount).toBe(18);
  });

  it('different atlasId → distinct batches', () => {
    const b = new BatchBuilder();
    const cmds = [
      cmd({ atlasId: 1 }),
      cmd({ atlasId: 2 }),
      cmd({ atlasId: 1 }),
    ];
    b.build(cmds, 3);
    // All sortKey=0, so order after sort is by (pipeline, blend, atlas).
    // atlas 1 commands fuse, atlas 2 stands alone.
    expect(b.batchCount).toBe(2);
    const atlases = [b.batches[0]!.atlasId, b.batches[1]!.atlasId].sort();
    expect(atlases).toEqual([1, 2]);
  });

  it('different blend → distinct batches', () => {
    const b = new BatchBuilder();
    b.build(
      [cmd({ blendMode: 'normal' }), cmd({ blendMode: 'additive' })],
      2,
    );
    expect(b.batchCount).toBe(2);
  });

  it('different pipeline → distinct batches', () => {
    const b = new BatchBuilder();
    b.build([cmd({ pipeline: 'skinned' }), cmd({ pipeline: 'sprite' })], 2);
    expect(b.batchCount).toBe(2);
  });

  it('sortKey lifts commands into their own batch when it breaks adjacency', () => {
    const b = new BatchBuilder();
    // Two skinned/atlas1 with sortKey=0 and one skinned/atlas2 with sortKey=-1.
    // Sort order: atlas2(sk=-1), atlas1(sk=0), atlas1(sk=0).
    b.build(
      [
        cmd({ atlasId: 1, sortKey: 0, indexCount: 3 }),
        cmd({ atlasId: 1, sortKey: 0, indexCount: 6 }),
        cmd({ atlasId: 2, sortKey: -1, indexCount: 9 }),
      ],
      3,
    );
    expect(b.batchCount).toBe(2);
    // First batch should be the lower sortKey.
    expect(b.batches[0]!.atlasId).toBe(2);
    expect(b.batches[1]!.atlasId).toBe(1);
    expect(b.batches[1]!.drawCount).toBe(2);
  });

  it('indirect records are contiguous across the indirect buffer', () => {
    const b = new BatchBuilder();
    const cmds = [
      cmd({ indexCount: 3, boneBase: 10 }),
      cmd({ indexCount: 6, boneBase: 20 }),
    ];
    b.build(cmds, 2);
    expect(b.batchCount).toBe(1);
    expect(b.batches[0]!.drawCount).toBe(2);

    const ind = b.indirect;
    // record 0
    expect(ind[0]).toBe(3);
    expect(ind[INDIRECT_STRIDE_U32 - 1]).toBe(10);
    // record 1
    expect(ind[INDIRECT_STRIDE_U32 + 0]).toBe(6);
    expect(ind[2 * INDIRECT_STRIDE_U32 - 1]).toBe(20);
  });

  it('grows capacity past initial draw size without dropping commands', () => {
    // Start tiny so we exercise the growth branch.
    const b = new BatchBuilder(2, 2);
    const N = 50;
    const cmds: DrawCommand[] = [];
    for (let i = 0; i < N; i++) {
      cmds.push(cmd({ atlasId: 1, indexCount: i + 1, boneBase: i }));
    }
    b.build(cmds, N);
    expect(b.batchCount).toBe(1);
    const batch = b.batches[0]!;
    expect(batch.drawCount).toBe(N);
    let sum = 0;
    for (let i = 1; i <= N; i++) sum += i;
    expect(batch.totalIndexCount).toBe(sum);
  });

  it('grows batch capacity past initial size', () => {
    // Force one batch per command by using distinct atlas ids.
    const b = new BatchBuilder(2, 64);
    const N = 8;
    const cmds: DrawCommand[] = [];
    for (let i = 0; i < N; i++) cmds.push(cmd({ atlasId: i + 1 }));
    b.build(cmds, N);
    expect(b.batchCount).toBe(N);
  });

  it('rebuild clears previous batches', () => {
    const b = new BatchBuilder();
    b.build([cmd({}), cmd({}), cmd({})], 3);
    expect(b.batchCount).toBe(1);
    b.build([], 0);
    expect(b.batchCount).toBe(0);
  });
});
