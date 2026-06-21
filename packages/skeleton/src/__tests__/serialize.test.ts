import { describe, expect, it } from 'vitest';
import {
  type SkeletonDoc,
  docToBin,
  fromBin,
  fromDoc,
  snapshotBone,
  toBin,
  toDoc,
} from '../index.js';

const sampleDoc: SkeletonDoc = {
  bones: [
    { id: 'uuid-leaf', name: 'leaf', parentId: 'uuid-mid', length: 2, bindLocal: [1, 0, 0, 1, 5, 0] },
    { id: 'uuid-root', name: 'root', parentId: null, length: 0, bindLocal: [1, 0, 0, 1, 0, 0] },
    { id: 'uuid-mid', name: 'mid', parentId: 'uuid-root', length: 5, bindLocal: [1, 0, 0, 1, 3, 0] },
  ],
};

describe('fromDoc / toDoc', () => {
  it('round-trips through document form (re-ordered topologically)', () => {
    const { skeleton, idToIndex } = fromDoc(sampleDoc);
    // Bones now in topo order:
    expect(skeleton.bones.map((b) => b.name)).toEqual(['root', 'mid', 'leaf']);
    // idToIndex maps UUIDs to their topo positions.
    expect(idToIndex.get('uuid-root')).toBe(0);
    expect(idToIndex.get('uuid-mid')).toBe(1);
    expect(idToIndex.get('uuid-leaf')).toBe(2);

    const back = toDoc(skeleton, (i) => `id-${skeleton.bones[i]!.name}`);
    expect(back.bones.map((b) => b.name)).toEqual(['root', 'mid', 'leaf']);
    expect(back.bones[1]!.parentId).toBe('id-root');
    expect(back.bones[2]!.parentId).toBe('id-mid');
    expect(back.bones[0]!.parentId).toBe(null);
  });

  it('rejects duplicate ids', () => {
    expect(() =>
      fromDoc({
        bones: [
          { id: 'x', name: 'a', parentId: null, length: 0, bindLocal: [1, 0, 0, 1, 0, 0] },
          { id: 'x', name: 'b', parentId: null, length: 0, bindLocal: [1, 0, 0, 1, 0, 0] },
        ],
      }),
    ).toThrow(/duplicate/);
  });

  it('rejects unknown parent id', () => {
    expect(() =>
      fromDoc({
        bones: [
          { id: 'a', name: 'a', parentId: 'ghost', length: 0, bindLocal: [1, 0, 0, 1, 0, 0] },
        ],
      }),
    ).toThrow(/unknown parent/);
  });
});

describe('fromBin / toBin', () => {
  it('round-trips through binary form', () => {
    const { skeleton } = fromDoc(sampleDoc);
    const bin = toBin(skeleton, { copy: true });
    expect(bin.bones.map((b) => b.name)).toEqual(['root', 'mid', 'leaf']);
    const reloaded = fromBin(bin);
    expect(reloaded.bones.map((b) => b.name)).toEqual(['root', 'mid', 'leaf']);
  });

  it('detects out-of-order parent indices in binary input', () => {
    expect(() =>
      fromBin({
        bones: [
          { name: 'a', parent: 1, length: 0, bindLocal: new Float32Array([1, 0, 0, 1, 0, 0]) },
          { name: 'b', parent: -1, length: 0, bindLocal: new Float32Array([1, 0, 0, 1, 0, 0]) },
        ],
      }),
    ).toThrow(/topo order/);
  });

  it('docToBin convenience routes through skeleton', () => {
    const bin = docToBin(sampleDoc);
    expect(bin.bones).toHaveLength(3);
    expect(bin.bones[0]!.parent).toBe(-1);
  });
});

describe('snapshotBone', () => {
  it('captures live state without aliasing', () => {
    const { skeleton } = fromDoc(sampleDoc);
    const snap = snapshotBone(skeleton.bones[1]!);
    expect(snap.name).toBe('mid');
    expect(snap.parent).toBe(0);
    expect(snap.local).toHaveLength(6);
    // Mutating snapshot does not affect bone.
    snap.local[0] = 999;
    expect(skeleton.bones[1]!.local[0]).not.toBe(999);
  });
});
