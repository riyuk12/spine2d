/**
 * importFlow.test.ts — exercises the asset-import pipeline (collection +
 * root bone + auto-mesh + auto-weight + slot) and the auto-remesh hook
 * (BoneTool's command path → setMeshWeights re-dispatch).
 *
 * The real `AssetPipeline` runs in a worker and decodes `File`s into
 * `ImageBitmap`s; that's awkward in jsdom. Instead we drive the same
 * commands the import handler would emit, swapping the `ImageBitmap` →
 * `ImageData` step for a synthetic `ImageData` built in-process.
 *
 * What we assert:
 *   1. The import produces exactly one new collection, one root bone,
 *      one mesh with >4 vertices, and one slot — all linked.
 *   2. Every mesh vertex has per-vertex weights summing to ≈ 1.
 *   3. Adding a second bone (via the `addBone` command — the same path
 *      `BoneTool` exercises) causes the auto-remesh hook to dispatch
 *      `setMeshWeights`, and some vertices end up bound to the new bone.
 */

import { describe, expect, it, beforeAll } from 'vitest';
import {
  DocumentStore,
  addBone,
  addCollection,
  addMesh,
  addSlot,
  createDocument,
  newId,
  type Document,
  type Id,
  type VertexWeights,
} from '@s2d/document';

import { autoMeshAndWeight } from '../autoMeshAndWeight';
import { autoWeight, type AutoWeightBone } from '../autoWeight';
import { installAutoRemeshHook } from '../../adapters/autoRemeshHook';

// ---- Synthetic bitmap ------------------------------------------------------

/**
 * Build a 64×64 red square with transparent corners. Corners are 12×12
 * fully-transparent blocks so the alpha-tracer produces a recognisable
 * octagonal outline.
 */
function makeImageData(): ImageData {
  const w = 64;
  const h = 64;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const inCorner =
        (x < 12 && y < 12) ||
        (x >= w - 12 && y < 12) ||
        (x < 12 && y >= h - 12) ||
        (x >= w - 12 && y >= h - 12);
      const idx = (y * w + x) * 4;
      data[idx] = 255; // R
      data[idx + 1] = 0;
      data[idx + 2] = 0;
      data[idx + 3] = inCorner ? 0 : 255;
    }
  }
  return { data, width: w, height: h, colorSpace: 'srgb' } as ImageData;
}

/**
 * jsdom doesn't implement `OffscreenCanvas.getImageData`. We monkey-patch
 * `HTMLCanvasElement.prototype.getContext` so the very first call to it
 * returns a 2d context whose `getImageData` returns our synthetic data,
 * and whose `drawImage` is a no-op. Good enough for the autoMeshAndWeight
 * pipeline which only ever needs the alpha bytes back.
 */
function installCanvasShim(imgData: ImageData): void {
  // Disable OffscreenCanvas branch by undefining it on globalThis so
  // bitmapToImageData falls back to the HTMLCanvasElement code path.
  const g = globalThis as { OffscreenCanvas?: unknown };
  g.OffscreenCanvas = undefined;

  const proto = HTMLCanvasElement.prototype as unknown as {
    getContext: (kind: string) => unknown;
  };
  proto.getContext = function getContext(): unknown {
    return {
      drawImage(): void {
        /* no-op */
      },
      getImageData(): ImageData {
        return imgData;
      },
    };
  };
}

/**
 * Build a fake `ImageBitmap` carrying width/height; the synthetic
 * `getContext` reads the pixels from a captured `ImageData` so we don't
 * actually need an `ImageBitmap` implementation.
 */
function fakeBitmap(w: number, h: number): ImageBitmap {
  return { width: w, height: h, close(): void {} } as unknown as ImageBitmap;
}

// ---- Import handler (synchronous, no worker) ------------------------------

interface ImportResult {
  collectionId: Id;
  rootBoneId: Id;
  meshId: Id;
  slotId: Id;
}

function runSyntheticImport(store: DocumentStore, bitmap: ImageBitmap, name: string): ImportResult {
  const collectionId = newId();
  store.dispatch(addCollection({ id: collectionId, name, origin: { x: 0, y: 0 } }));

  const rootBoneId = newId();
  store.dispatch(
    addBone({
      id: rootBoneId,
      name: 'root',
      parentId: null,
      collectionId,
      length: 100,
    }),
  );

  const geometry = autoMeshAndWeight(bitmap);
  const vertexCount = geometry.vertices.length >>> 1;
  const weights: VertexWeights[] = Array.from({ length: vertexCount }, () => ({
    boneIds: [rootBoneId],
    weights: [1],
  }));

  const meshId = newId();
  store.dispatch(
    addMesh({
      id: meshId,
      name,
      assetId: null,
      collectionId,
      vertices: geometry.vertices,
      uvs: geometry.uvs,
      indices: geometry.indices,
      weights,
    }),
  );

  const slotId = newId();
  store.dispatch(
    addSlot({
      id: slotId,
      name,
      boneId: rootBoneId,
      collectionId,
      attachmentId: meshId,
      attachmentIds: [meshId],
    }),
  );

  return { collectionId, rootBoneId, meshId, slotId };
}

// ---- Tests ----------------------------------------------------------------

beforeAll(() => {
  installCanvasShim(makeImageData());
});

describe('asset import → auto-mesh + auto-weight', () => {
  it('creates one collection / bone / mesh / slot, all linked', () => {
    const store = new DocumentStore(createDocument({ name: 'test' }));
    const initialCollections = Object.keys(store.getState().collections).length;

    const bmp = fakeBitmap(64, 64);
    const r = runSyntheticImport(store, bmp, 'square');

    const doc: Document = store.getState();

    // 1 new collection.
    expect(Object.keys(doc.collections).length).toBe(initialCollections + 1);
    const c = doc.collections[r.collectionId];
    expect(c).toBeDefined();
    expect(c!.name).toBe('square');

    // 1 root bone, inside the new collection, pointing into skeleton.
    const root = doc.skeleton.bones[r.rootBoneId];
    expect(root).toBeDefined();
    expect(root!.parentId).toBeNull();
    expect(root!.collectionId).toBe(r.collectionId);
    expect(c!.rootBoneIds).toContain(r.rootBoneId);

    // 1 mesh, >4 vertices (alpha-trace should produce a decent outline).
    const mesh = doc.meshes[r.meshId];
    expect(mesh).toBeDefined();
    const vCount = mesh!.vertices.length >>> 1;
    expect(vCount).toBeGreaterThan(4);
    expect(mesh!.indices.length).toBeGreaterThan(0);
    expect(mesh!.indices.length % 3).toBe(0);
    expect(mesh!.uvs.length).toBe(mesh!.vertices.length);
    expect(mesh!.collectionId).toBe(r.collectionId);

    // 1 slot, bound to root and showing the mesh.
    const slot = doc.slots[r.slotId];
    expect(slot).toBeDefined();
    expect(slot!.boneId).toBe(r.rootBoneId);
    expect(slot!.attachmentId).toBe(r.meshId);
    expect(slot!.collectionId).toBe(r.collectionId);
    expect(c!.slotIds).toContain(r.slotId);
  });

  it('every mesh vertex has total weight ≈ 1', () => {
    const store = new DocumentStore(createDocument({ name: 'test' }));
    const r = runSyntheticImport(store, fakeBitmap(64, 64), 'square');
    const mesh = store.getState().meshes[r.meshId]!;
    expect(mesh.weights.length).toBe(mesh.vertices.length >>> 1);
    for (const vw of mesh.weights) {
      const sum = vw.weights.reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 5);
    }
  });

  it('adding a bone via the command path re-weights through the hook', () => {
    const store = new DocumentStore(createDocument({ name: 'test' }));
    installAutoRemeshHook(store);
    const r = runSyntheticImport(store, fakeBitmap(64, 64), 'square');

    // Before the second bone, every vertex is 100% on root.
    const before = store.getState().meshes[r.meshId]!.weights;
    for (const vw of before) {
      expect(vw.boneIds).toEqual([r.rootBoneId]);
    }

    // Add a second bone parked inside the mesh — its bone-heat segment is
    // close enough to many vertices that the diffusion solve must allocate
    // non-trivial weight to it.
    const secondBoneId = newId();
    store.dispatch(
      addBone({
        id: secondBoneId,
        name: 'arm',
        parentId: null,
        collectionId: r.collectionId,
        bind: { position: [48, 32], rotation: 0, scale: [1, 1], shear: [0, 0] },
        length: 12,
      }),
    );

    const after = store.getState().meshes[r.meshId]!.weights;
    // The hook re-weighted — some vertices must now reference the new bone.
    const sawSecond = after.some((vw) => vw.boneIds.includes(secondBoneId));
    expect(sawSecond).toBe(true);
    // All vertices still sum to ≈ 1.
    for (const vw of after) {
      const sum = vw.weights.reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(1, 5);
    }
  });
});

describe('autoWeight unit', () => {
  it('single bone → 100% bind without solver', () => {
    const bone: AutoWeightBone = {
      id: 'b1',
      parentId: null,
      position: [0, 0],
      rotation: 0,
      scale: [1, 1],
      length: 100,
    };
    const weights = autoWeight(
      { vertices: [0, 0, 10, 0, 10, 10, 0, 10], indices: [0, 1, 2, 0, 2, 3] },
      [bone],
    );
    expect(weights.length).toBe(4);
    for (const vw of weights) {
      expect(vw.boneIds).toEqual(['b1']);
      expect(vw.weights).toEqual([1]);
    }
  });
});
