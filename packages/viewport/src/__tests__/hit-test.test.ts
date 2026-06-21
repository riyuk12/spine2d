import { describe, expect, it } from 'vitest';
import { createDocument, type Document } from '@s2d/document';
import {
  distancePointToSegment,
  hitTestBones,
  hitTestMeshVertex,
  hitTestTransformGizmo,
} from '../hit-test.js';

function docWithBone(opts: {
  px?: number; py?: number; rotation?: number; length?: number;
}): Document {
  const doc = createDocument();
  const id = 'bone-1';
  doc.skeleton.bones[id] = {
    id,
    name: 'bone1',
    parentId: null,
    bind: {
      position: [opts.px ?? 0, opts.py ?? 0],
      rotation: opts.rotation ?? 0,
      scale: [1, 1],
      shear: [0, 0],
    },
    length: opts.length ?? 100,
    inheritRotation: true,
    inheritScale: true,
  };
  doc.skeleton.rootBoneIds.push(id);
  return doc;
}

describe('hit-test', () => {
  it('distancePointToSegment clamps to endpoints', () => {
    expect(distancePointToSegment(-5, 0, 0, 0, 10, 0).distance).toBeCloseTo(5);
    expect(distancePointToSegment(15, 0, 0, 0, 10, 0).distance).toBeCloseTo(5);
    expect(distancePointToSegment(5, 3, 0, 0, 10, 0).distance).toBeCloseTo(3);
  });

  it('hits a horizontal bone right at its midpoint', () => {
    const doc = docWithBone({});
    const hit = hitTestBones(doc, 50, 0.5, 2);
    expect(hit).not.toBeNull();
    expect(hit!.boneId).toBe('bone-1');
    expect(hit!.t).toBeCloseTo(0.5, 5);
  });

  it('misses when point is outside the threshold', () => {
    const doc = docWithBone({});
    const hit = hitTestBones(doc, 50, 50, 5);
    expect(hit).toBeNull();
  });

  it('hits a rotated bone tip', () => {
    const doc = docWithBone({ rotation: Math.PI / 2, length: 100 });
    // Bone head at (0,0), rotation π/2 → tip at (0, 100). Click near tip:
    const hit = hitTestBones(doc, 0.4, 100, 2);
    expect(hit).not.toBeNull();
    expect(hit!.t).toBeCloseTo(1, 2);
  });

  it('hitTestMeshVertex finds nearest vertex within threshold', () => {
    const doc = createDocument();
    doc.meshes['m'] = {
      id: 'm',
      name: 'm',
      assetId: null,
      vertices: [0, 0, 10, 0, 0, 10],
      uvs: [],
      indices: [],
      weights: [],
    };
    const hit = hitTestMeshVertex(doc, 'm', 10.1, 0.1, 1);
    expect(hit).not.toBeNull();
    expect(hit!.index).toBe(1);

    const miss = hitTestMeshVertex(doc, 'm', 100, 100, 1);
    expect(miss).toBeNull();
  });

  it('hitTestTransformGizmo picks the X axis when cursor lies on it', () => {
    const h = hitTestTransformGizmo({ x: 130, y: 100 }, { x: 100, y: 100 }, 50, 4);
    expect(h?.handle).toBe('translate-x');
  });

  it('hitTestTransformGizmo picks the rotate ring at the edge', () => {
    const h = hitTestTransformGizmo({ x: 150, y: 100 }, { x: 100, y: 100 }, 50, 3);
    expect(h?.handle).toBe('rotate');
  });
});
