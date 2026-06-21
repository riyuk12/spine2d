/**
 * sceneBuilder.test.ts — unit tests for the WebGPU scene builder.
 *
 * We don't actually spin up a GPU in jsdom — we install a fake renderer /
 * backend pair that records `loadAtlas` / `uploadMesh` / `setBoneMatrices`
 * calls. The scene builder consumes the renderer through a small surface
 * (`setActiveRenderer`) so this stub plugs in cleanly.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createDocument,
  type Document,
  type Id,
} from '@s2d/document';
import {
  _resetSceneBuilderCaches,
  buildSceneFromDocument,
  setActiveRenderer,
} from '../sceneBuilder';
import { setCutoutMode } from '../../cutoutMode';

// ---------------------------------------------------------------------------
// Fake renderer / backend
// ---------------------------------------------------------------------------

interface FakeBackend {
  loadAtlasCalls: number;
  uploadMeshCalls: number;
  loadAtlas(): number;
  uploadMesh(): number;
}

interface FakeRenderer {
  backend: 'webgpu';
  setBoneMatricesCalls: number;
  setBoneMatrices(matrices: Float32Array, count: number): void;
  _unsafeBackend(): FakeBackend;
}

function makeFakeRenderer(): FakeRenderer & { backend_: FakeBackend } {
  const backend: FakeBackend = {
    loadAtlasCalls: 0,
    uploadMeshCalls: 0,
    loadAtlas() { this.loadAtlasCalls++; return this.loadAtlasCalls; },
    uploadMesh() { this.uploadMeshCalls++; return (this.uploadMeshCalls * 0x10000) | 0; },
  };
  const renderer: FakeRenderer & { backend_: FakeBackend } = {
    backend: 'webgpu',
    backend_: backend,
    setBoneMatricesCalls: 0,
    setBoneMatrices() { this.setBoneMatricesCalls++; },
    _unsafeBackend() { return backend; },
  };
  return renderer;
}

// ---------------------------------------------------------------------------
// Asset bitmap stub
// ---------------------------------------------------------------------------

// The scene builder calls `getAssetBitmap` to fetch the ImageBitmap for an
// asset. In jsdom there's no real ImageBitmap; we stash a minimal stand-in
// keyed by the asset id used in the test.
import { setAssetBitmap } from '../../adapters/assetBitmaps';

function fakeBitmap(w: number, h: number): ImageBitmap {
  // The renderer only reads `.width` / `.height`; cast a plain object.
  return { width: w, height: h, close() {} } as unknown as ImageBitmap;
}

// ---------------------------------------------------------------------------
// Document fixtures
// ---------------------------------------------------------------------------

function makeDocWith(opts: {
  assetId: Id;
  meshId: Id;
  boneId: Id;
  collectionId: Id;
  slotId: Id;
  vertices: number[];
  indices: number[];
  uvs: number[];
  assetW: number;
  assetH: number;
}): Document {
  const doc = createDocument({ name: 'test' });
  const {
    assetId,
    meshId,
    boneId,
    collectionId,
    slotId,
    vertices,
    indices,
    uvs,
    assetW,
    assetH,
  } = opts;
  doc.assets[assetId] = {
    id: assetId,
    kind: 'image',
    name: 'a',
    uri: `blob://${assetId}`,
    width: assetW,
    height: assetH,
  };
  doc.collections[collectionId] = {
    id: collectionId,
    name: 'C',
    origin: { x: 0, y: 0 },
    rootBoneIds: [boneId],
    slotIds: [slotId],
    activeAnimationId: null,
    visible: true,
    locked: false,
  };
  doc.collectionOrder.push(collectionId);
  doc.skeleton.rootBoneIds.push(boneId);
  doc.skeleton.bones[boneId] = {
    id: boneId,
    name: 'root',
    parentId: null,
    collectionId,
    bind: { position: [0, 0], rotation: 0, scale: [1, 1], shear: [0, 0] },
    length: 0,
    inheritRotation: true,
    inheritScale: true,
  };
  doc.meshes[meshId] = {
    id: meshId,
    name: 'm',
    collectionId,
    assetId,
    vertices,
    uvs,
    indices,
    weights: vertices.length === 0
      ? []
      : new Array(vertices.length >>> 1).fill(0).map(() => ({ boneIds: [boneId], weights: [1] })),
  };
  doc.slots[slotId] = {
    id: slotId,
    name: 's',
    collectionId,
    boneId,
    attachmentId: meshId,
    attachmentIds: [meshId],
    color: [1, 1, 1, 1],
    blendMode: 'normal',
    drawOrder: 0,
  };
  doc.slotOrder.push(slotId);
  return doc;
}

const SCENE_ARGS = {
  viewProj: new Float32Array(16),
  viewportWidth: 800,
  viewportHeight: 600,
  time: 0,
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('buildSceneFromDocument', () => {
  let fake: ReturnType<typeof makeFakeRenderer>;

  beforeEach(() => {
    fake = makeFakeRenderer();
    // Cast the fake to whatever the API wants — internal contract is just
    // `backend`, `_unsafeBackend()`, `setBoneMatrices`.
    setActiveRenderer(fake as unknown as Parameters<typeof setActiveRenderer>[0]);
    _resetSceneBuilderCaches();
  });

  afterEach(() => {
    setActiveRenderer(null);
    // Cutout mode is a global singleton; clear it so it doesn't bleed
    // into the next test.
    setCutoutMode({ active: false, assetId: null });
  });

  it('emits an empty scene when renderer is not ready', () => {
    setActiveRenderer(null);
    const doc = makeDocWith({
      assetId: 'A', meshId: 'M', boneId: 'B', collectionId: 'C', slotId: 'S',
      vertices: [], indices: [], uvs: [],
      assetW: 32, assetH: 32,
    });
    const scene = buildSceneFromDocument(doc, SCENE_ARGS);
    expect(scene.commandCount).toBe(0);
    expect(scene.commands.length).toBe(0);
  });

  it('emits a sprite quad when mesh has zero vertices', () => {
    const doc = makeDocWith({
      assetId: 'A', meshId: 'M', boneId: 'B', collectionId: 'C', slotId: 'S',
      vertices: [], indices: [], uvs: [],
      assetW: 32, assetH: 32,
    });
    setAssetBitmap('A', fakeBitmap(32, 32), 'blob:fake');
    const scene = buildSceneFromDocument(doc, SCENE_ARGS);
    expect(scene.commandCount).toBeGreaterThanOrEqual(1);
    const cmd = scene.commands[0]!;
    expect(cmd.pipeline).toBe('sprite');
    expect(cmd.indexCount).toBe(6); // quad = 2 tris = 6 indices
    expect(cmd.atlasId).toBeGreaterThan(0);
  });

  it('emits a skinned mesh command when mesh has vertices, with bone palette including the anchor', () => {
    // A 4-vert quad in atlas-pixel space, all weighted to the anchor bone.
    const verts = [0, 0, 32, 0, 32, 32, 0, 32];
    const uvs = [0, 0, 1, 0, 1, 1, 0, 1];
    const idx = [0, 1, 2, 0, 2, 3];
    const doc = makeDocWith({
      assetId: 'A', meshId: 'M', boneId: 'B', collectionId: 'C', slotId: 'S',
      vertices: verts, indices: idx, uvs,
      assetW: 32, assetH: 32,
    });
    setAssetBitmap('A', fakeBitmap(32, 32), 'blob:fake');
    const scene = buildSceneFromDocument(doc, SCENE_ARGS);
    // A triangulated mesh emits: (a) one 'skinned' draw, (b) one
    // 'debug-line' wireframe overlay draw on top. Accept ≥1 with the
    // skinned command first; the wireframe is a deformation-development
    // aid that landed alongside this test.
    expect(scene.commandCount).toBeGreaterThanOrEqual(1);
    const cmd = scene.commands[0]!;
    expect(cmd.pipeline).toBe('skinned');
    expect(cmd.indexCount).toBe(6);
    // Bone palette upload happened.
    expect(fake.setBoneMatricesCalls).toBeGreaterThan(0);
    // Bone base offset is > 0 (slot 0 is reserved as global identity, then
    // the anchor occupies slot 1+).
    expect(cmd.boneBase).toBeGreaterThanOrEqual(1);
  });

  it('caches atlases per asset id across frames', () => {
    const doc = makeDocWith({
      assetId: 'A', meshId: 'M', boneId: 'B', collectionId: 'C', slotId: 'S',
      vertices: [], indices: [], uvs: [],
      assetW: 32, assetH: 32,
    });
    setAssetBitmap('A', fakeBitmap(32, 32), 'blob:fake');
    buildSceneFromDocument(doc, SCENE_ARGS);
    buildSceneFromDocument(doc, SCENE_ARGS);
    buildSceneFromDocument(doc, SCENE_ARGS);
    expect(fake.backend_.loadAtlasCalls).toBe(1);
  });

  it('caches sprite-quad uploads per (asset, w, h) across frames', () => {
    const doc = makeDocWith({
      assetId: 'A', meshId: 'M', boneId: 'B', collectionId: 'C', slotId: 'S',
      vertices: [], indices: [], uvs: [],
      assetW: 32, assetH: 32,
    });
    setAssetBitmap('A', fakeBitmap(32, 32), 'blob:fake');
    buildSceneFromDocument(doc, SCENE_ARGS);
    const after1 = fake.backend_.uploadMeshCalls;
    buildSceneFromDocument(doc, SCENE_ARGS);
    expect(fake.backend_.uploadMeshCalls).toBe(after1);
  });

  it('renders only a single sprite for the selected asset when cutout mode is active', () => {
    // The doc has a fully-triangulated skinned mesh — under the normal
    // path that would emit a skinned draw (plus wireframe). With cutout
    // mode active, the per-collection loop must be skipped entirely and
    // only the one sprite command must be emitted.
    const verts = [0, 0, 32, 0, 32, 32, 0, 32];
    const uvs = [0, 0, 1, 0, 1, 1, 0, 1];
    const idx = [0, 1, 2, 0, 2, 3];
    const doc = makeDocWith({
      assetId: 'A', meshId: 'M', boneId: 'B', collectionId: 'C', slotId: 'S',
      vertices: verts, indices: idx, uvs,
      assetW: 64, assetH: 48,
    });
    setAssetBitmap('A', fakeBitmap(64, 48), 'blob:fake');
    setCutoutMode({ active: true, assetId: 'A' });

    const scene = buildSceneFromDocument(doc, SCENE_ARGS);
    expect(scene.commandCount).toBe(1);
    const cmd = scene.commands[0]!;
    expect(cmd.pipeline).toBe('sprite');
    expect(cmd.atlasId).toBeGreaterThan(0);
    expect(cmd.indexCount).toBe(6); // quad
  });
});
