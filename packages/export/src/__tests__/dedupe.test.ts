/**
 * Dedupe stage — identical meshes collapse to one, unused bones are dropped.
 */

import { describe, it, expect } from 'vitest';
import { createDocument, newId, type Document, type MeshDoc, type BoneDoc } from '@s2d/document';
import { dedupeDocument } from '../bake/dedupe.js';

function makeMesh(id: string, name = 'm'): MeshDoc {
  return {
    id,
    name,
    assetId: null,
    vertices: [0, 0, 1, 0, 1, 1, 0, 1],
    uvs: [0, 0, 1, 0, 1, 1, 0, 1],
    indices: [0, 1, 2, 0, 2, 3],
    weights: [],
  };
}

function makeBone(id: string, name: string, parentId: string | null = null): BoneDoc {
  return {
    id,
    name,
    parentId,
    bind: { position: [0, 0], rotation: 0, scale: [1, 1], shear: [0, 0] },
    length: 10,
    inheritRotation: true,
    inheritScale: true,
  };
}

describe('dedupeDocument', () => {
  it('collapses identical meshes', () => {
    const doc = createDocument({ name: 't' });
    const a = newId();
    const b = newId();
    const c = newId();
    doc.meshes[a] = makeMesh(a, 'A');
    doc.meshes[b] = makeMesh(b, 'B'); // identical geometry to a
    doc.meshes[c] = { ...makeMesh(c, 'C'), vertices: [9, 9, 8, 8, 7, 7, 6, 6] };
    const slotId = newId();
    doc.slots[slotId] = {
      id: slotId,
      name: 's',
      boneId: 'x',
      attachmentId: b,
      attachmentIds: [a, b, c],
      color: [1, 1, 1, 1],
      blendMode: 'normal',
      drawOrder: 0,
    };
    doc.slotOrder.push(slotId);

    const result = dedupeDocument(doc);
    expect(result.stats.meshesDropped).toBe(1);
    // The B alias should have been removed and the slot redirected to A or C.
    expect(Object.keys(result.document.meshes).length).toBe(2);
    const slot = result.document.slots[slotId]!;
    expect(slot.attachmentIds.length).toBeLessThanOrEqual(2);
    // The attachmentId must point at a surviving mesh.
    expect(Object.keys(result.document.meshes)).toContain(slot.attachmentId);
  });

  it('drops bones with no incoming references', () => {
    const doc = createDocument({ name: 'b' });
    const root = newId();
    const used = newId();
    const orphan = newId();
    doc.skeleton.bones[root] = makeBone(root, 'root');
    doc.skeleton.bones[used] = makeBone(used, 'child', root);
    doc.skeleton.bones[orphan] = makeBone(orphan, 'lonely');
    doc.skeleton.rootBoneIds = [root, orphan];

    const slotId = newId();
    doc.slots[slotId] = {
      id: slotId,
      name: 's',
      boneId: used,
      attachmentId: null,
      attachmentIds: [],
      color: [1, 1, 1, 1],
      blendMode: 'normal',
      drawOrder: 0,
    };
    doc.slotOrder.push(slotId);

    const result = dedupeDocument(doc);
    expect(result.stats.bonesDropped).toBeGreaterThanOrEqual(1);
    expect(result.document.skeleton.bones[orphan]).toBeUndefined();
    expect(result.document.skeleton.bones[used]).toBeDefined();
    expect(result.document.skeleton.bones[root]).toBeDefined();
  });

  it('returns input unchanged when nothing to dedupe', () => {
    const doc = createDocument({ name: 'q' });
    const result = dedupeDocument(doc);
    expect(result.stats.meshesDropped).toBe(0);
    expect(result.stats.bonesDropped).toBe(0);
    expect(result.stats.slotsDropped).toBe(0);
    expect(result.stats.animationsDropped).toBe(0);
  });
});
