/**
 * Tests for `commitPolygon` — the load-bearing command-sequence behind
 * cutout mode. Given an outline + asset, it should produce a new collection
 * containing one bone, one triangulated mesh, and one slot.
 */

import { describe, expect, it } from 'vitest';
import { createDocument, DocumentStore } from '@s2d/document';
import { commitPolygon } from '../cutoutCommit';

function makeStoreWithAsset(): { store: DocumentStore; assetId: string } {
  const store = new DocumentStore(createDocument());
  const doc = store.getState();
  const assetId = 'A1';
  doc.assets[assetId] = {
    id: assetId,
    kind: 'image',
    name: 'test.png',
    uri: 'blob://test',
    width: 200,
    height: 100,
  };
  return { store, assetId };
}

describe('commitPolygon', () => {
  it('rejects degenerate outlines (<3 points)', () => {
    const { store, assetId } = makeStoreWithAsset();
    const result = commitPolygon({
      store,
      doc: store.getState(),
      assetId,
      assetW: 200,
      assetH: 100,
      outline: [0, 0, 10, 0], // only 2 points
    });
    expect(result).toBeNull();
    expect(Object.keys(store.getState().skeleton.bones).length).toBe(0);
  });

  it('rejects when asset dimensions are zero', () => {
    const { store, assetId } = makeStoreWithAsset();
    const result = commitPolygon({
      store,
      doc: store.getState(),
      assetId,
      assetW: 0,
      assetH: 100,
      outline: [0, 0, 20, 0, 10, 20],
    });
    expect(result).toBeNull();
  });

  it('creates a new collection containing a bone + mesh + slot for a triangle outline', () => {
    const { store, assetId } = makeStoreWithAsset();
    const beforeCollections = Object.keys(store.getState().collections).length;
    const result = commitPolygon({
      store,
      doc: store.getState(),
      assetId,
      assetW: 200,
      assetH: 100,
      // A simple triangle: (10,10), (50,10), (30,40). Centroid = (30, 20).
      outline: [10, 10, 50, 10, 30, 40],
    });
    expect(result).not.toBeNull();
    const r = result!;
    const s = store.getState();

    // One brand-new collection.
    expect(Object.keys(s.collections).length).toBe(beforeCollections + 1);
    expect(s.collections[r.collectionId]).toBeDefined();
    // Default name follows "Cut N" pattern.
    expect(s.collections[r.collectionId]!.name).toMatch(/^Cut \d+$/);

    // Exactly one bone, mesh, slot.
    expect(Object.keys(s.skeleton.bones).length).toBe(1);
    expect(Object.keys(s.meshes).length).toBe(1);
    expect(Object.keys(s.slots).length).toBe(1);
  });

  it('places the bone at the outline centroid in world (Y-up) coords', () => {
    const { store, assetId } = makeStoreWithAsset();
    // Quad enclosing image-pixel (40..60, 40..60) — in world-Y-up that's
    // (40..60, -40..-60). Centroid = (50, -50).
    commitPolygon({
      store,
      doc: store.getState(),
      assetId,
      assetW: 200,
      assetH: 100,
      outline: [40, -40, 60, -40, 60, -60, 40, -60],
    });
    const bone = Object.values(store.getState().skeleton.bones)[0]!;
    expect(bone.bind.position[0]).toBeCloseTo(50, 6);
    expect(bone.bind.position[1]).toBeCloseTo(-50, 6);
    expect(bone.parentId).toBe(null); // root of its own collection
  });

  it('mesh has all 3 outline verts (and possibly interior ones) + at least 1 triangle', () => {
    const { store, assetId } = makeStoreWithAsset();
    const result = commitPolygon({
      store,
      doc: store.getState(),
      assetId,
      assetW: 200,
      assetH: 100,
      outline: [10, 10, 50, 10, 30, 40],
    });
    const mesh = Object.values(store.getState().meshes)[0]!;
    // Triangle has 3 outline pts; autoMesh may add interior verts depending
    // on density — assert ≥3, not exactly 3.
    expect(mesh.vertices.length / 2).toBeGreaterThanOrEqual(3);
    expect(mesh.indices.length).toBeGreaterThanOrEqual(3);
    expect(mesh.indices.length % 3).toBe(0);
    expect(mesh.assetId).toBe('A1');
    expect(result!.vertexCount).toBe(mesh.vertices.length / 2);
    expect(result!.triangleCount).toBe(mesh.indices.length / 3);
  });

  it('mesh verts are in doc-Y-down space (X passes through, Y negated)', () => {
    const { store, assetId } = makeStoreWithAsset();
    // Outline in world-Y-up: image-pixel rect (40..60, 40..60) renders at
    // world (40..60, -40..-60). After commitPolygon's Y-negation the doc
    // verts live in [40,60] × [40,60] — the image-pixel rect.
    commitPolygon({
      store,
      doc: store.getState(),
      assetId,
      assetW: 200,
      assetH: 100,
      outline: [40, -40, 60, -40, 60, -60, 40, -60],
    });
    const mesh = Object.values(store.getState().meshes)[0]!;
    for (let i = 0; i < mesh.vertices.length; i += 2) {
      const x = mesh.vertices[i]!;
      const y = mesh.vertices[i + 1]!;
      expect(x).toBeGreaterThanOrEqual(40 - 1e-6);
      expect(x).toBeLessThanOrEqual(60 + 1e-6);
      expect(y).toBeGreaterThanOrEqual(40 - 1e-6);
      expect(y).toBeLessThanOrEqual(60 + 1e-6);
    }
  });

  it('UVs sub-region the asset (0..1 of full asset, NOT bbox-normalized)', () => {
    const { store, assetId } = makeStoreWithAsset();
    commitPolygon({
      store,
      doc: store.getState(),
      assetId,
      assetW: 200,
      assetH: 100,
      outline: [40, -40, 60, -40, 60, -60, 40, -60],
    });
    const mesh = Object.values(store.getState().meshes)[0]!;
    // U in [40/200, 60/200] = [0.2, 0.3]; V in [40/100, 60/100] = [0.4, 0.6].
    for (let i = 0; i < mesh.uvs.length; i += 2) {
      expect(mesh.uvs[i]!).toBeGreaterThanOrEqual(0.2 - 1e-6);
      expect(mesh.uvs[i]!).toBeLessThanOrEqual(0.3 + 1e-6);
      expect(mesh.uvs[i + 1]!).toBeGreaterThanOrEqual(0.4 - 1e-6);
      expect(mesh.uvs[i + 1]!).toBeLessThanOrEqual(0.6 + 1e-6);
    }
  });

  it('every mesh vertex is weighted 1.0 to the new bone', () => {
    const { store, assetId } = makeStoreWithAsset();
    commitPolygon({
      store,
      doc: store.getState(),
      assetId,
      assetW: 200,
      assetH: 100,
      outline: [10, 10, 50, 10, 30, 40],
    });
    const bone = Object.values(store.getState().skeleton.bones)[0]!;
    const mesh = Object.values(store.getState().meshes)[0]!;
    expect(mesh.weights.length).toBe(mesh.vertices.length / 2);
    for (const w of mesh.weights) {
      expect(w.boneIds).toEqual([bone.id]);
      expect(w.weights).toEqual([1]);
    }
  });

  it('slot binds to the new bone and lives in the new collection', () => {
    const { store, assetId } = makeStoreWithAsset();
    const result = commitPolygon({
      store,
      doc: store.getState(),
      assetId,
      assetW: 200,
      assetH: 100,
      outline: [10, 10, 50, 10, 30, 40],
    })!;
    const slot = store.getState().slots[result.slotId]!;
    expect(slot.boneId).toBe(result.boneId);
    expect(slot.attachmentId).toBe(result.meshId);
    expect(slot.collectionId).toBe(result.collectionId);
  });

  it('each call produces a NEW collection — they do not share state', () => {
    const { store, assetId } = makeStoreWithAsset();
    const a = commitPolygon({
      store,
      doc: store.getState(),
      assetId,
      assetW: 200,
      assetH: 100,
      outline: [10, 10, 50, 10, 30, 40],
    })!;
    const b = commitPolygon({
      store,
      doc: store.getState(),
      assetId,
      assetW: 200,
      assetH: 100,
      outline: [70, 10, 110, 10, 90, 40],
    })!;
    expect(a.collectionId).not.toBe(b.collectionId);
    expect(a.boneId).not.toBe(b.boneId);
    expect(a.meshId).not.toBe(b.meshId);
    expect(a.slotId).not.toBe(b.slotId);
    // Names auto-increment.
    const s = store.getState();
    expect(s.collections[a.collectionId]!.name).toBe('Cut 1');
    expect(s.collections[b.collectionId]!.name).toBe('Cut 2');
  });

  it('honors an explicit name override', () => {
    const { store, assetId } = makeStoreWithAsset();
    const r = commitPolygon({
      store,
      doc: store.getState(),
      assetId,
      assetW: 200,
      assetH: 100,
      outline: [10, 10, 50, 10, 30, 40],
      name: 'head',
    })!;
    const s = store.getState();
    expect(s.collections[r.collectionId]!.name).toBe('head');
    expect(s.skeleton.bones[r.boneId]!.name).toBe('head');
    expect(s.slots[r.slotId]!.name).toBe('head');
  });
});
