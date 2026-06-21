/**
 * sceneBuilder — turn a Document into a renderer Scene.
 *
 * Lifecycle:
 *   The Viewport calls `buildSceneFromDocument` once per rAF tick. The
 *   builder owns persistent caches keyed by document object identity so
 *   uploaded meshes / atlases are not re-uploaded each frame.
 *
 * Pipelines used:
 *   - `sprite`     : background quad covering the full atlas for any slot
 *                    whose mesh has zero vertices (just-imported, unrigged).
 *   - `skinned`    : the deformable mesh path (when mesh has vertices).
 *   - `debug-line` : bone gizmo overlay (segments + tip dots).
 *
 * Bone matrix palette:
 *   One global flat Float32Array of 6 floats per bone, packed as
 *   [a, b, c, d, tx, ty] (column-major 2x3). Each visible collection takes
 *   a contiguous range of slots starting at `boneBase`, which DrawCommands
 *   reference. Slot 0 is reserved as the global identity (so an empty
 *   skinned vertex with boneIdx=0 produces the rest position).
 *
 * Rest pose:
 *   The very first frame a collection is built we capture its bind-pose
 *   inverse world matrices and cache them. `inverseRest = inverse(world)`.
 *   This matches the mmp convention: `skin[b] = world[b] * inverseRest[b]`,
 *   which is identity at bind pose. Re-capture via `captureRestPose`.
 */

import type {
  AnimationDoc,
  BoneDoc,
  CollectionDoc,
  Document,
  Id,
  IkConstraintDoc,
  MeshDoc,
  SlotDoc,
} from '@s2d/document';
import {
  packSkinningVertexAttributes,
  type SkinnedVertexAttributes,
} from '@s2d/skinning/shader-bridge';
import { toFloat16, toUnorm16 } from '@s2d/skinning/shader-bridge';
import type { DrawCommand, IBackend, Renderer, Scene } from '@s2d/renderer';
import { getAssetBitmap } from '../adapters/assetBitmaps';
import { getCutoutMode } from '../cutoutMode';
import {
  buildCollectionBones,
  computeBoneWorldMatrices,
  solveCollectionPose,
  mat3Identity,
  mat3Invert,
  sampleAnimationForBones,
  type BoneSnapshot,
  type Mat3,
} from './skinning';
import { DEBUG, fmtAffine, mat3Summary } from './debug';
import { extractMeshEdges } from './wireframeEdges';

// Expose the DEBUG toggle so other packages (renderer/atlas) can read it
// without taking a hard dep on the editor app.
(globalThis as unknown as { __s2d_DEBUG?: typeof DEBUG }).__s2d_DEBUG = DEBUG;

let _frameCounter = 0;
let _lastFrameLogAt = 0;
const _restPoseLogged = new Set<Id>();
const _meshUploadLogged = new Set<Id>();

/* ------------------------------------------------------------------ */
/*  Renderer access                                                   */
/* ------------------------------------------------------------------ */

/**
 * The Renderer the ViewportStub mounted. The scene builder is a no-op until
 * this is set (set from `ViewportStub.onRendererReady`).
 */
let _renderer: Renderer | null = null;

export function setActiveRenderer(r: Renderer | null): void {
  _renderer = r;
  // Drop caches that point at the previous renderer's GPU handles.
  _atlasCache.clear();
  _meshCache.clear();
  _wireframeCache.clear();
  _restPose.clear();
}

export function getActiveRenderer(): Renderer | null {
  return _renderer;
}

/* ------------------------------------------------------------------ */
/*  Caches                                                            */
/* ------------------------------------------------------------------ */

/** Atlas id per assetId. */
const _atlasCache = new Map<Id, number>();

interface MeshCacheEntry {
  /** Opaque handle from `IBackend.uploadMesh`. */
  handle: number;
  /** Vertex byte offset (decoded from the handle). */
  vertexOffset: number;
  /** Index slot (in u16) offset. */
  indexOffset: number;
  /** Number of indices uploaded. */
  indexCount: number;
  /** Vertex count uploaded (informational). */
  vertexCount: number;
  /** Version of the mesh data — used to invalidate. */
  version: string;
  /** Pipeline that consumes this mesh. */
  pipeline: 'sprite' | 'skinned' | 'debug-line';
}

const _meshCache = new Map<string, MeshCacheEntry>();

/**
 * Per-mesh wireframe overlay slot. We reserve a single buffer region per
 * mesh sized for its edge+crosshair byte count and rewrite the positions
 * each frame via `updateMeshVertices`. Topology is fixed (edges, crosshair
 * count) so the byte size doesn't change once allocated.
 */
const _wireframeCache = new Map<Id, MeshCacheEntry>();

/** Wireframe overlay toggle. Default ON while debugging deformation. */
const _SHOW_WIREFRAME = true;

/** Cached rest-pose inverse matrices per collection. */
const _restPose = new Map<Id, Map<Id, Mat3>>();

/**
 * Force re-capture of a collection's rest pose on the next frame.
 * Called when the user adds/removes bones or hits "Capture Rest Pose".
 */
export function invalidateRestPose(collectionId?: Id): void {
  if (collectionId) _restPose.delete(collectionId);
  else _restPose.clear();
}

/** Test/diagnostic — clear all caches (does not touch the renderer). */
export function _resetSceneBuilderCaches(): void {
  _atlasCache.clear();
  _meshCache.clear();
  _wireframeCache.clear();
  _restPose.clear();
}

/* ------------------------------------------------------------------ */
/*  Bone palette buffer                                               */
/* ------------------------------------------------------------------ */

/** Reusable scratch for the flat bone matrix array (6 floats per bone). */
let _boneScratch = new Float32Array(64 * 6);

function ensureBoneScratch(boneCount: number): Float32Array {
  if (_boneScratch.length < boneCount * 6) {
    let n = _boneScratch.length;
    while (n < boneCount * 6) n *= 2;
    _boneScratch = new Float32Array(n);
  }
  return _boneScratch;
}

/** Identity affine. Slot 0 is always identity so unrigged verts work. */
const IDENTITY_AFFINE = [1, 0, 0, 1, 0, 0] as const;

/* ------------------------------------------------------------------ */
/*  Output draw command pool                                          */
/* ------------------------------------------------------------------ */

/** Pre-allocated DrawCommand pool — reused across frames to avoid GC. */
const _commandPool: DrawCommand[] = [];

function getCommand(i: number): DrawCommand {
  let c = _commandPool[i];
  if (!c) {
    c = {
      pipeline: 'skinned',
      atlasId: 0,
      blendMode: 'normal',
      vertexOffset: 0,
      indexOffset: 0,
      indexCount: 0,
      boneBase: 0,
      sortKey: 0,
    };
    _commandPool[i] = c;
  }
  return c;
}

/* ------------------------------------------------------------------ */
/*  Vertex packing                                                    */
/* ------------------------------------------------------------------ */

/**
 * Build a sprite-pipeline quad covering (0,0) → (w, h) in atlas-pixel space.
 * Vertex layout: pos f32x2 (8) + uv f32x2 (8) + color unorm8x4 (4) = 20 bytes.
 *
 * Used only by the untriangulated-fallback path (see `ensureSpriteQuad`).
 * Vertices are emitted with Y negated so the asset-Y-down image displays
 * upright under the camera's Y-up world.
 */
function buildSpriteQuad(width: number, height: number): {
  vertices: ArrayBufferView;
  indices: Uint16Array;
} {
  const buf = new ArrayBuffer(4 * 20);
  const f32 = new Float32Array(buf);
  const u8 = new Uint8Array(buf);
  const writeVert = (i: number, x: number, y: number, u: number, v: number) => {
    const off = i * 20;
    f32[i * 5] = x;
    f32[i * 5 + 1] = y;
    f32[i * 5 + 2] = u;
    f32[i * 5 + 3] = v;
    u8[off + 16] = 255;
    u8[off + 17] = 255;
    u8[off + 18] = 255;
    u8[off + 19] = 255;
  };
  writeVert(0, 0, 0, 0, 0);
  writeVert(1, width, 0, 1, 0);
  writeVert(2, width, -height, 1, 1);
  writeVert(3, 0, -height, 0, 1);
  return { vertices: new Uint8Array(buf), indices: new Uint16Array([0, 1, 2, 0, 2, 3]) };
}

/**
 * Pack mesh vertices into the renderer's skinned vertex layout (16 bytes):
 *   pos f16x2 + uv unorm16x2 + boneIdx u8x4 + weight unorm8x4.
 *
 * Bone indices reference the GLOBAL bone palette (i.e. include `boneBase`).
 * We pass `boneBase` here so each mesh's vertex has an absolute index that
 * works without bone-base patching at draw time.
 *
 * Weights are quantised to u8 sum-to-255 per vertex.
 */
function packSkinnedMeshVertices(
  mesh: MeshDoc,
  boneIdInCollection: Map<Id, number>,
  boneBase: number,
): { vertices: Uint8Array; indices: Uint16Array; vertexCount: number } {
  const n = mesh.vertices.length >>> 1;
  const out = new Uint8Array(n * 16);
  const dv = new DataView(out.buffer);
  // We negate Y to convert atlas-Y-down → world-Y-up (camera is Y-up).
  for (let v = 0; v < n; v++) {
    const px = mesh.vertices[v * 2] ?? 0;
    const py = mesh.vertices[v * 2 + 1] ?? 0;
    const u = mesh.uvs[v * 2] ?? 0;
    const w = mesh.uvs[v * 2 + 1] ?? 0;
    const pxH = toFloat16(px);
    const pyH = toFloat16(-py);
    const uU = toUnorm16(u);
    const vU = toUnorm16(w);
    dv.setUint16(v * 16 + 0, pxH, true);
    dv.setUint16(v * 16 + 2, pyH, true);
    dv.setUint16(v * 16 + 4, uU, true);
    dv.setUint16(v * 16 + 6, vU, true);

    const vw = mesh.weights[v];
    // Quantise up to 4 influences. We require at minimum one bone with
    // weight 1.0 (the slot's bone) — caller guarantees this for the default
    // single-bone rig.
    const bi = [0, 0, 0, 0];
    const wq = [0, 0, 0, 0];
    if (vw && vw.boneIds.length > 0) {
      let totalW = 0;
      for (let k = 0; k < Math.min(4, vw.boneIds.length); k++) {
        totalW += Math.max(0, vw.weights[k] ?? 0);
      }
      if (totalW <= 0) {
        // No usable weights — bind to slot 0 (identity).
        bi[0] = 0;
        wq[0] = 255;
      } else {
        let acc = 0;
        for (let k = 0; k < Math.min(4, vw.boneIds.length); k++) {
          const bid = vw.boneIds[k];
          const ww = (vw.weights[k] ?? 0) / totalW;
          const local = bid !== undefined ? boneIdInCollection.get(bid) : undefined;
          const absIdx = local !== undefined ? boneBase + local : 0;
          bi[k] = Math.max(0, Math.min(255, absIdx));
          if (k === 3) wq[k] = 255 - acc;
          else {
            const q = Math.round(ww * 255);
            wq[k] = q;
            acc += q;
          }
        }
        // Defensive: clamp negative residual from rounding.
        if (wq[3]! < 0) wq[3] = 0;
      }
    } else {
      bi[0] = 0;
      wq[0] = 255;
    }
    out[v * 16 + 8] = bi[0]!;
    out[v * 16 + 9] = bi[1]!;
    out[v * 16 + 10] = bi[2]!;
    out[v * 16 + 11] = bi[3]!;
    out[v * 16 + 12] = wq[0]!;
    out[v * 16 + 13] = wq[1]!;
    out[v * 16 + 14] = wq[2]!;
    out[v * 16 + 15] = wq[3]!;
  }
  const indices = new Uint16Array(mesh.indices);
  return { vertices: out, indices, vertexCount: n };
}

/* ------------------------------------------------------------------ */
/*  Mesh / atlas registration                                         */
/* ------------------------------------------------------------------ */

function ensureAtlas(backend: IBackend, assetId: Id, bitmap: ImageBitmap): number {
  const existing = _atlasCache.get(assetId);
  if (existing !== undefined) return existing;
  const id: number = backend.loadAtlas(bitmap);
  _atlasCache.set(assetId, id);
  return id;
}

function spriteMeshVersion(assetId: Id, w: number, h: number): string {
  return `sprite:${assetId}:${w}x${h}`;
}

function ensureSpriteQuad(
  backend: IBackend,
  assetId: Id,
  width: number,
  height: number,
): MeshCacheEntry {
  const key = `sq:${assetId}:${width}x${height}`;
  const existing = _meshCache.get(key);
  if (existing) return existing;
  const { vertices, indices } = buildSpriteQuad(width, height);
  const handle = backend.uploadMesh(vertices, indices);
  const vertexOffset = Math.floor(handle / 0x10000);
  const indexOffset = handle & 0xffff;
  const entry: MeshCacheEntry = {
    handle,
    vertexOffset,
    indexOffset,
    indexCount: indices.length,
    vertexCount: vertices.byteLength / 20,
    version: spriteMeshVersion(assetId, width, height),
    pipeline: 'sprite',
  };
  _meshCache.set(key, entry);
  return entry;
}

function skinnedMeshVersion(mesh: MeshDoc, boneBase: number): string {
  // Include vertex + weights data signature so a `setMeshWeights` (post
  // auto-weight redistribution) invalidates the cached GPU buffer. If we
  // skip weights, the GPU stays bound to the OLD `[100% root]` weights
  // forever — bones rotate but vertices never move.
  const n = mesh.vertices.length;
  const last = mesh.vertices[n - 1] ?? 0;
  const first = mesh.vertices[0] ?? 0;
  // Cheap weight signature: combined hash of bone-ID prefixes and the
  // first weight of every 32nd vertex. Stable enough to detect rebinds
  // without a full pass.
  let wHash = 0;
  const stride = Math.max(1, Math.floor(mesh.weights.length / 32));
  for (let i = 0; i < mesh.weights.length; i += stride) {
    const vw = mesh.weights[i];
    if (!vw) continue;
    for (let k = 0; k < vw.boneIds.length; k++) {
      const bid = vw.boneIds[k] ?? '';
      const w0 = vw.weights[k] ?? 0;
      // Mix in 4 chars of bone id + weight quantized to int.
      for (let c = 0; c < Math.min(4, bid.length); c++) {
        wHash = ((wHash * 31) + bid.charCodeAt(c)) | 0;
      }
      wHash = ((wHash * 31) + ((w0 * 255) | 0)) | 0;
    }
  }
  return `mesh:${mesh.id}:${n}:${first}:${last}:${mesh.indices.length}:w${wHash}:base${boneBase}`;
}

function ensureSkinnedMesh(
  backend: IBackend,
  mesh: MeshDoc,
  boneIdInCollection: Map<Id, number>,
  boneBase: number,
): MeshCacheEntry | null {
  if (mesh.vertices.length === 0 || mesh.indices.length === 0) return null;

  const version = skinnedMeshVersion(mesh, boneBase);
  const key = `sm:${mesh.id}:base${boneBase}`;
  const existing = _meshCache.get(key);
  if (existing && existing.version === version) return existing;

  const { vertices, indices, vertexCount } = packSkinnedMeshVertices(
    mesh,
    boneIdInCollection,
    boneBase,
  );
  const handle = backend.uploadMesh(vertices, indices);
  const vertexOffset = Math.floor(handle / 0x10000);
  const indexOffset = handle & 0xffff;
  const entry: MeshCacheEntry = {
    handle,
    vertexOffset,
    indexOffset,
    indexCount: indices.length,
    vertexCount,
    version,
    pipeline: 'skinned',
  };
  _meshCache.set(key, entry);

  if (DEBUG.enabled && !_meshUploadLogged.has(mesh.id)) {
    _meshUploadLogged.add(mesh.id);
    logMeshUpload(mesh, vertices, vertexCount, indices.length, boneIdInCollection, boneBase);
  }
  return entry;
}

/**
 * Emit `[s2d:mesh]`, `[s2d:weights]`, and `[s2d:vert0..2]` lines for the
 * first upload of a skinned mesh. Mirrors mmp's mesh-upload diagnostics.
 */
function logMeshUpload(
  mesh: MeshDoc,
  packed: Uint8Array,
  vertexCount: number,
  indexCount: number,
  boneIdInCollection: Map<Id, number>,
  boneBase: number,
): void {
  // Build boneId → vertex count distribution from the doc weights.
  const dist: Record<string, number> = {};
  for (const vw of mesh.weights) {
    if (!vw) continue;
    for (let k = 0; k < vw.boneIds.length; k++) {
      const bid = vw.boneIds[k];
      const w = vw.weights[k] ?? 0;
      if (!bid || w <= 0) continue;
      dist[bid] = (dist[bid] ?? 0) + 1;
    }
  }
  // eslint-disable-next-line no-console
  console.info(`[s2d:mesh] meshId=${mesh.id} verts=${vertexCount} indices=${indexCount}`);
  // eslint-disable-next-line no-console
  console.info(`[s2d:weights] meshId=${mesh.id} distribution=${JSON.stringify(dist)}`);

  // Decode first 3 packed vertex records from `packed`.
  const dv = new DataView(packed.buffer, packed.byteOffset, packed.byteLength);
  const limit = Math.min(3, vertexCount);
  for (let i = 0; i < limit; i++) {
    const off = i * 16;
    // pos f16 — read the raw doc value (more useful for diff than f16-decoded).
    const px = mesh.vertices[i * 2] ?? 0;
    const py = mesh.vertices[i * 2 + 1] ?? 0;
    const u = mesh.uvs[i * 2] ?? 0;
    const v = mesh.uvs[i * 2 + 1] ?? 0;
    const b0 = packed[off + 8] ?? 0;
    const b1 = packed[off + 9] ?? 0;
    const b2 = packed[off + 10] ?? 0;
    const b3 = packed[off + 11] ?? 0;
    const w0 = packed[off + 12] ?? 0;
    const w1 = packed[off + 13] ?? 0;
    const w2 = packed[off + 14] ?? 0;
    const w3 = packed[off + 15] ?? 0;
    void dv;
    // eslint-disable-next-line no-console
    console.info(
      `[s2d:vert${i}] pos=[${px.toFixed(3)},${py.toFixed(3)}] uv=[${u.toFixed(4)},${v.toFixed(4)}] boneIdx=[${b0},${b1},${b2},${b3}] boneW=[${w0},${w1},${w2},${w3}]`,
    );
  }
  void boneIdInCollection;
  void boneBase;
}

/* ------------------------------------------------------------------ */
/*  Bone gizmos                                                       */
/* ------------------------------------------------------------------ */

interface BoneGizmoUpload {
  entry: MeshCacheEntry;
}

/**
 * Build a debug-line vertex array containing one segment per bone (line
 * pairs). Returns the bytes for the renderer's debug-line layout
 * (pos f32x2 + color unorm8x4 = 12 bytes).
 *
 * Length-0 anchor bones are represented as tiny crosshair-style segments
 * (length 0 means we emit a single tiny segment so the GPU draws SOMETHING
 * at the anchor location; otherwise it's invisible).
 */
function buildBoneGizmoVertices(
  worldMats: Map<Id, Mat3>,
  bones: readonly BoneSnapshot[],
  boneDocs: Record<Id, BoneDoc>,
): { vertices: Uint8Array; indices: Uint16Array; lineCount: number } {
  if (bones.length === 0) return { vertices: new Uint8Array(0), indices: new Uint16Array(0), lineCount: 0 };

  // For length>0: emit one segment (origin → tip).
  // For length=0 (anchor): emit a small cross (4 short segments).
  type Seg = { x0: number; y0: number; x1: number; y1: number };
  const segs: Seg[] = [];
  for (const b of bones) {
    const m = worldMats.get(b.id);
    if (!m) continue;
    const doc = boneDocs[b.id];
    if (!doc) continue;
    const ox = m[6] as number;
    const oy = m[7] as number;
    if (doc.length > 0) {
      // Tip = origin + R * (length, 0).
      const tx = ox + (m[0] as number) * doc.length;
      const ty = oy + (m[1] as number) * doc.length;
      // Negate Y to match the world's Y-up + Y-down doc convention.
      segs.push({ x0: ox, y0: -oy, x1: tx, y1: -ty });
    } else {
      // Anchor dot — small 4-line crosshair (so it's visible at any zoom).
      const r = 4;
      segs.push({ x0: ox - r, y0: -oy, x1: ox + r, y1: -oy });
      segs.push({ x0: ox, y0: -oy - r, x1: ox, y1: -oy + r });
    }
  }

  const lineCount = segs.length;
  const vertCount = lineCount * 2;
  const vertices = new Uint8Array(vertCount * 12);
  const dv = new DataView(vertices.buffer);
  // Orange-ish bone color (matches mmp).
  const cR = 230, cG = 165, cB = 50, cA = 220;
  for (let i = 0; i < lineCount; i++) {
    const s = segs[i]!;
    const off0 = (i * 2) * 12;
    dv.setFloat32(off0, s.x0, true);
    dv.setFloat32(off0 + 4, s.y0, true);
    vertices[off0 + 8] = cR;
    vertices[off0 + 9] = cG;
    vertices[off0 + 10] = cB;
    vertices[off0 + 11] = cA;
    const off1 = (i * 2 + 1) * 12;
    dv.setFloat32(off1, s.x1, true);
    dv.setFloat32(off1 + 4, s.y1, true);
    vertices[off1 + 8] = cR;
    vertices[off1 + 9] = cG;
    vertices[off1 + 10] = cB;
    vertices[off1 + 11] = cA;
  }
  // Index buffer: 1:1 sequential, since lines are independent.
  const indices = new Uint16Array(vertCount);
  for (let i = 0; i < vertCount; i++) indices[i] = i;
  return { vertices, indices, lineCount };
}

/**
 * Build a debug-line vertex buffer that draws the wireframe of a deformed
 * mesh: one line per unique triangle edge, plus a tiny 2-segment cross at
 * each vertex so they're visible at any zoom.
 *
 * `deformedXY` is a flat Float32Array `[x0, y0, x1, y1, ...]` in the SAME
 * Y-up world space the skinned pipeline rasterises to. The caller is
 * expected to have CPU-applied the bone palette so positions match what
 * the GPU is drawing.
 */
function buildMeshWireframeVertices(
  deformedXY: Float32Array,
  indices: ArrayLike<number>,
): { vertices: Uint8Array; indices: Uint16Array; lineCount: number } {
  // Collect line segments: one per unique edge + 2 per vertex (crosshair).
  const edges = extractMeshEdges(Array.from(indices));
  const vertexCount = deformedXY.length >>> 1;
  const crossR = 3; // half-extent of vertex crosshair in world units

  type Seg = { x0: number; y0: number; x1: number; y1: number };
  const segs: Seg[] = [];

  for (const e of edges) {
    const ax = deformedXY[e.a * 2] ?? 0;
    const ay = deformedXY[e.a * 2 + 1] ?? 0;
    const bx = deformedXY[e.b * 2] ?? 0;
    const by = deformedXY[e.b * 2 + 1] ?? 0;
    segs.push({ x0: ax, y0: ay, x1: bx, y1: by });
  }
  for (let v = 0; v < vertexCount; v++) {
    const x = deformedXY[v * 2] ?? 0;
    const y = deformedXY[v * 2 + 1] ?? 0;
    segs.push({ x0: x - crossR, y0: y, x1: x + crossR, y1: y });
    segs.push({ x0: x, y0: y - crossR, x1: x, y1: y + crossR });
  }

  const lineCount = segs.length;
  const vertCount = lineCount * 2;
  const vertices = new Uint8Array(vertCount * 12);
  const dv = new DataView(vertices.buffer);
  // Cyan-ish wireframe, translucent so the texture below stays readable.
  const cR = 80, cG = 220, cB = 240, cA = 200;
  for (let i = 0; i < lineCount; i++) {
    const s = segs[i]!;
    const off0 = i * 2 * 12;
    dv.setFloat32(off0, s.x0, true);
    dv.setFloat32(off0 + 4, s.y0, true);
    vertices[off0 + 8] = cR;
    vertices[off0 + 9] = cG;
    vertices[off0 + 10] = cB;
    vertices[off0 + 11] = cA;
    const off1 = (i * 2 + 1) * 12;
    dv.setFloat32(off1, s.x1, true);
    dv.setFloat32(off1 + 4, s.y1, true);
    vertices[off1 + 8] = cR;
    vertices[off1 + 9] = cG;
    vertices[off1 + 10] = cB;
    vertices[off1 + 11] = cA;
  }
  const indicesOut = new Uint16Array(vertCount);
  for (let i = 0; i < vertCount; i++) indicesOut[i] = i;
  return { vertices, indices: indicesOut, lineCount };
}

/**
 * Compute deformed XY positions for every vertex of a skinned mesh by
 * applying the bone palette weighted-sum on CPU — mirrors the WGSL
 * shader's math exactly. Returns a flat Float32Array `[x0, y0, x1, y1, ...]`
 * in Y-up world space (same coordinate system the rasteriser sees).
 *
 * Used to build the wireframe overlay so the visible edges/vertices track
 * the deformed mesh perfectly each frame.
 */
function computeDeformedVertexXY(
  mesh: MeshDoc,
  palette: Float32Array,
  boneIdInCollection: Map<Id, number>,
  boneBase: number,
): Float32Array {
  const n = mesh.vertices.length >>> 1;
  const out = new Float32Array(n * 2);
  for (let v = 0; v < n; v++) {
    const px = mesh.vertices[v * 2] ?? 0;
    const py = mesh.vertices[v * 2 + 1] ?? 0;
    // Pack-time Y negation: doc-Y-down → world-Y-up.
    const restX = px;
    const restY = -py;
    let defX = 0;
    let defY = 0;
    let totalW = 0;
    const vw = mesh.weights[v];
    if (vw && vw.boneIds.length > 0) {
      const limit = Math.min(4, vw.boneIds.length);
      for (let k = 0; k < limit; k++) {
        const bid = vw.boneIds[k];
        const w = vw.weights[k] ?? 0;
        if (!bid || w <= 0) continue;
        const local = boneIdInCollection.get(bid);
        if (local === undefined) continue;
        const off = (boneBase + local) * 6;
        const a = palette[off + 0] ?? 0;
        const b = palette[off + 1] ?? 0;
        const c = palette[off + 2] ?? 0;
        const d = palette[off + 3] ?? 0;
        const tx = palette[off + 4] ?? 0;
        const ty = palette[off + 5] ?? 0;
        defX += w * (a * restX + c * restY + tx);
        defY += w * (b * restX + d * restY + ty);
        totalW += w;
      }
    }
    if (totalW === 0) {
      defX = restX;
      defY = restY;
    } else if (totalW !== 1) {
      defX /= totalW;
      defY /= totalW;
    }
    out[v * 2] = defX;
    out[v * 2 + 1] = defY;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/*  Public API                                                        */
/* ------------------------------------------------------------------ */

export interface BuildSceneArgs {
  viewProj: Float32Array;
  viewportWidth: number;
  viewportHeight: number;
  /** Animation playhead time (seconds). */
  time: number;
}

const EMPTY_SCENE: Scene = {
  viewProj: new Float32Array(16),
  viewport: { width: 1, height: 1 },
  clearColor: [0.047, 0.051, 0.063, 1.0],
  commands: [],
  commandCount: 0,
};

/**
 * Build a Scene describing everything to render at `time`.
 *
 * If the renderer isn't ready yet, returns an empty scene (the Viewport
 * still draws a clear, so the canvas is non-empty).
 */
export function buildSceneFromDocument(doc: Document, args: BuildSceneArgs): Scene {
  const renderer = _renderer;
  if (!renderer || !renderer.backend) {
    return {
      ...EMPTY_SCENE,
      viewProj: args.viewProj,
      viewport: { width: args.viewportWidth, height: args.viewportHeight },
    };
  }
  const backend = (renderer as unknown as { _unsafeBackend(): IBackend | null })._unsafeBackend();
  if (!backend) return EMPTY_SCENE;

  // Cutout-mode short-circuit. When active, the viewport stops drawing the
  // normal scene and shows a single chosen asset at world origin so the
  // KnifeTool can author polygon cutouts on it. We re-use the existing
  // sprite-quad upload path so this code stays minimally invasive — no
  // bone palette, no rest pose, no per-collection loop.
  {
    const mode = getCutoutMode();
    if (mode.active && mode.assetId !== null) {
      const asset = doc.assets[mode.assetId];
      const bitmap = asset ? getAssetBitmap(mode.assetId) : undefined;
      if (asset && bitmap) {
        // Slot 0 of the bone palette is the global identity (sprite verts
        // are not skinned, but the renderer is happiest when slot 0 is
        // always identity-filled).
        const palette = ensureBoneScratch(1);
        writeIdentity(palette, 0);
        renderer.setBoneMatrices(palette, 1);

        const aw = asset.width ?? bitmap.width;
        const ah = asset.height ?? bitmap.height;
        const atlasId = ensureAtlas(backend, mode.assetId, bitmap);
        const entry = ensureSpriteQuad(backend, mode.assetId, aw, ah);
        const cmd = getCommand(0);
        cmd.pipeline = 'sprite';
        cmd.atlasId = atlasId;
        cmd.blendMode = 'normal';
        cmd.vertexOffset = entry.vertexOffset;
        cmd.indexOffset = entry.indexOffset;
        cmd.indexCount = entry.indexCount;
        cmd.boneBase = 0;
        cmd.sortKey = 0;
        return {
          viewProj: args.viewProj,
          viewport: { width: args.viewportWidth, height: args.viewportHeight },
          clearColor: [0.047, 0.051, 0.063, 1.0],
          commands: [cmd],
          commandCount: 1,
        };
      }
    }
  }

  // Reserve slot 0 of the global bone palette for "identity".
  const palette = ensureBoneScratch(1 + countOwnedBones(doc));
  writeIdentity(palette, 0);
  let nextBoneSlot = 1;

  const commands: DrawCommand[] = [];
  let cmdCount = 0;
  let sortKey = 0;

  for (const cid of doc.collectionOrder) {
    const collection = doc.collections[cid];
    if (!collection || !collection.visible) continue;

    const bones = buildCollectionBones(collection, doc.skeleton.bones);
    if (bones.length === 0) continue;

    // Sample active animation (if any).
    let sample;
    if (collection.activeAnimationId !== null) {
      const anim: AnimationDoc | undefined = doc.animations[collection.activeAnimationId];
      if (anim) {
        try {
          sample = sampleAnimationForBones(anim, args.time);
        } catch {
          sample = undefined;
        }
      }
    }

    // IK preview: resolve the pose with any active constraints applied
    // *after* FK so the chain bones reach toward their target bones. The
    // bind/rest pose computed below stays pure FK on purpose (rest is the
    // inverse-bind reference frame, not a posed frame).
    const ikMap = doc.skeleton.ikConstraints;
    const ikOrder = doc.skeleton.ikConstraintOrder;
    const activeConstraints: IkConstraintDoc[] = [];
    if (ikMap !== undefined && ikOrder !== undefined) {
      for (const ikId of ikOrder) {
        const c = ikMap[ikId];
        if (c !== undefined) activeConstraints.push(c);
      }
    }
    const worldMats = activeConstraints.length > 0
      ? solveCollectionPose(collection, bones, sample, activeConstraints)
      : computeBoneWorldMatrices(collection, bones, sample);

    // Capture rest pose on first frame for this collection.
    let rest = _restPose.get(cid);
    if (!rest) {
      const bindWorld = computeBoneWorldMatrices(collection, bones, undefined);
      rest = new Map<Id, Mat3>();
      for (const [id, m] of bindWorld) {
        const inv = mat3Identity();
        mat3Invert(inv, m);
        rest.set(id, inv);
      }
      _restPose.set(cid, rest);

      if (DEBUG.enabled && !_restPoseLogged.has(cid)) {
        _restPoseLogged.add(cid);
        for (const b of bones) {
          const world = bindWorld.get(b.id);
          const inv = rest.get(b.id);
          const boneDoc = doc.skeleton.bones[b.id];
          const name = boneDoc?.name ?? b.id;
          // eslint-disable-next-line no-console
          console.info(
            `[s2d:rest] bone=${name} worldMatrix=${fmtAffine(mat3Summary(world))} inverseRestMatrix=${fmtAffine(mat3Summary(inv))}`,
          );
        }
      }
    }

    const boneBase = nextBoneSlot;
    const boneIdInCollection = new Map<Id, number>();
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i]!;
      boneIdInCollection.set(b.id, i);
      // skin[b] = world * inverseRest
      const world = worldMats.get(b.id);
      const inv = rest.get(b.id);
      const slot = boneBase + i;
      if (world && inv) {
        writeSkinMatrix(palette, slot, world, inv);
      } else {
        writeIdentity(palette, slot);
      }
    }
    nextBoneSlot += bones.length;

    // Emit a draw command per visible slot.
    for (const slotId of collection.slotIds) {
      const slot: SlotDoc | undefined = doc.slots[slotId];
      if (!slot || slot.attachmentId === null) continue;
      const mesh = doc.meshes[slot.attachmentId];
      if (!mesh || mesh.assetId === null) continue;
      const asset = doc.assets[mesh.assetId];
      if (!asset) continue;
      const bitmap = getAssetBitmap(mesh.assetId);
      if (!bitmap) continue;

      const atlasId = ensureAtlas(backend, mesh.assetId, bitmap);
      const aw = asset.width ?? bitmap.width;
      const ah = asset.height ?? bitmap.height;
      const triangulated = mesh.vertices.length > 0 && mesh.indices.length > 0;

      if (triangulated) {
        // Skinned mesh — drawn at deformed positions every frame. There's
        // intentionally NO sprite drawn behind it: a static sprite would
        // render an un-deformed copy of the image, leaving a "ghost"
        // wherever bones moved triangles inward. The skinned pipeline is
        // now reliable end-to-end (see the firstInstance fix in
        // batch-builder.ts).
        const entry = ensureSkinnedMesh(backend, mesh, boneIdInCollection, boneBase);
        if (entry) {
          const c = getCommand(cmdCount++);
          c.pipeline = 'skinned';
          c.atlasId = atlasId;
          c.blendMode = 'normal';
          c.vertexOffset = entry.vertexOffset;
          c.indexOffset = entry.indexOffset;
          c.indexCount = entry.indexCount;
          c.boneBase = boneBase;
          c.sortKey = sortKey++;
          commands.push(c);

          // Wireframe overlay: CPU-deform vertex positions, then upload
          // line segments (edges + per-vertex crosshairs) to a per-mesh
          // reserved slot. Drawn ON TOP of the skinned mesh via the
          // debug-line pipeline.
          if (_SHOW_WIREFRAME) {
            const deformed = computeDeformedVertexXY(
              mesh,
              palette,
              boneIdInCollection,
              boneBase,
            );
            const wf = buildMeshWireframeVertices(deformed, mesh.indices);
            if (wf.lineCount > 0) {
              let wfEntry = _wireframeCache.get(mesh.id);
              if (!wfEntry || wfEntry.indexCount !== wf.indices.length) {
                // First upload (or topology change): reserve a slot.
                const handle = backend.uploadMesh(wf.vertices, wf.indices);
                wfEntry = {
                  handle,
                  vertexOffset: Math.floor(handle / 0x10000),
                  indexOffset: handle & 0xffff,
                  indexCount: wf.indices.length,
                  vertexCount: wf.lineCount * 2,
                  version: 'wireframe',
                  pipeline: 'debug-line',
                };
                _wireframeCache.set(mesh.id, wfEntry);
              } else if (typeof backend.updateMeshVertices === 'function') {
                // Subsequent frames: rewrite vertex bytes in place.
                backend.updateMeshVertices(wfEntry.handle, wf.vertices);
              }
              const wc = getCommand(cmdCount++);
              wc.pipeline = 'debug-line';
              wc.atlasId = atlasId; // not actually sampled by debug-line, but batched by atlas
              wc.blendMode = 'normal';
              wc.vertexOffset = wfEntry.vertexOffset;
              wc.indexOffset = wfEntry.indexOffset;
              wc.indexCount = wfEntry.indexCount;
              wc.boneBase = 0;
              wc.sortKey = sortKey++; // drawn AFTER skinned (higher sortKey)
              commands.push(wc);
            }
          }
        }
      } else {
        // Untriangulated fallback: show the raw atlas image as a quad so
        // the user can still see what they imported. This branch is
        // dormant under our normal import flow (autoMeshAndWeight always
        // triangulates) but tests and partial-state recovery rely on it.
        const entry = ensureSpriteQuad(backend, mesh.assetId, aw, ah);
        const c = getCommand(cmdCount++);
        c.pipeline = 'sprite';
        c.atlasId = atlasId;
        c.blendMode = 'normal';
        c.vertexOffset = entry.vertexOffset;
        c.indexOffset = entry.indexOffset;
        c.indexCount = entry.indexCount;
        c.boneBase = 0;
        c.sortKey = sortKey++;
        commands.push(c);
      }
    }

    // Bone gizmos are drawn by the SVG overlay (@s2d/viewport's BoneOverlay)
    // which already handles length-0 anchors as small circles. We avoid
    // double-drawing by NOT emitting debug-line commands here. The
    // `buildBoneGizmoVertices` helper is still exported for tests / future
    // re-enable.
    void buildBoneGizmoVertices;
  }

  // Upload bone palette (one writeTexture per frame).
  if (nextBoneSlot > 0) {
    renderer.setBoneMatrices(palette, nextBoneSlot);
  }

  // Frame-level structured logs (throttled).
  if (DEBUG.enabled) {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (now - _lastFrameLogAt >= DEBUG.throttleMs) {
      _lastFrameLogAt = now;
      _frameCounter += 1;
      // eslint-disable-next-line no-console
      console.info(`[s2d:frame] n=${_frameCounter} commandCount=${cmdCount}`);

      // Palette per visible collection.
      let baseCursor = 1;
      for (const cid of doc.collectionOrder) {
        const c = doc.collections[cid];
        if (!c || !c.visible) continue;
        const cbones = buildCollectionBones(c, doc.skeleton.bones);
        if (cbones.length === 0) continue;
        const limit = Math.min(8, cbones.length);
        for (let i = 0; i < limit; i++) {
          const b = cbones[i]!;
          const slot = baseCursor + i;
          const off = slot * 6;
          const aff: [number, number, number, number, number, number] = [
            palette[off + 0] ?? 0,
            palette[off + 1] ?? 0,
            palette[off + 2] ?? 0,
            palette[off + 3] ?? 0,
            palette[off + 4] ?? 0,
            palette[off + 5] ?? 0,
          ];
          const boneDoc = doc.skeleton.bones[b.id];
          const name = boneDoc?.name ?? b.id;
          // eslint-disable-next-line no-console
          console.info(`[s2d:palette] bone${i} name=${name} skin=${fmtAffine(aff)}`);
        }
        baseCursor += cbones.length;
      }

      // Draw commands.
      for (let i = 0; i < cmdCount; i++) {
        const cm = commands[i]!;
        // eslint-disable-next-line no-console
        console.info(
          `[s2d:draw] pipeline=${cm.pipeline} atlas=${cm.atlasId} indexCount=${cm.indexCount} vertexOffset=${cm.vertexOffset}`,
        );
      }

    }
  }

  return {
    viewProj: args.viewProj,
    viewport: { width: args.viewportWidth, height: args.viewportHeight },
    clearColor: [0.047, 0.051, 0.063, 1.0],
    commands,
    commandCount: cmdCount,
  };
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                           */
/* ------------------------------------------------------------------ */

function countOwnedBones(doc: Document): number {
  let n = 0;
  for (const cid in doc.collections) {
    const c = doc.collections[cid];
    if (!c || !c.visible) continue;
    for (const bid in doc.skeleton.bones) {
      const b = doc.skeleton.bones[bid];
      if (b && b.collectionId === c.id) n++;
    }
  }
  return n;
}

/** Write 6-float identity affine at slot `i` of a flat bone palette. */
function writeIdentity(out: Float32Array, slot: number): void {
  const off = slot * 6;
  out[off + 0] = IDENTITY_AFFINE[0];
  out[off + 1] = IDENTITY_AFFINE[1];
  out[off + 2] = IDENTITY_AFFINE[2];
  out[off + 3] = IDENTITY_AFFINE[3];
  out[off + 4] = IDENTITY_AFFINE[4];
  out[off + 5] = IDENTITY_AFFINE[5];
}

/**
 * Compute `world * inverseRest` and write as a 6-float affine [a,b,c,d,tx,ty].
 *
 * Both bones and packed mesh vertices live in the camera's Y-up world space
 * (BoneTool writes `bind.position` from `screenToWorld`, which is Y-up; the
 * vertex packer negates the atlas-Y-down vertex Y at pack time). So the
 * standard `skin = W * invRest` is applied unchanged — no Y-flip conjugation.
 */
function writeSkinMatrix(
  out: Float32Array,
  slot: number,
  world: Mat3,
  inverseRest: Mat3,
): void {
  const aw0 = world[0] as number; const aw1 = world[1] as number;
  const aw3 = world[3] as number; const aw4 = world[4] as number;
  const aw6 = world[6] as number; const aw7 = world[7] as number;
  const bi0 = inverseRest[0] as number; const bi1 = inverseRest[1] as number;
  const bi3 = inverseRest[3] as number; const bi4 = inverseRest[4] as number;
  const bi6 = inverseRest[6] as number; const bi7 = inverseRest[7] as number;

  const a = aw0 * bi0 + aw3 * bi1;
  const b = aw1 * bi0 + aw4 * bi1;
  const c = aw0 * bi3 + aw3 * bi4;
  const d = aw1 * bi3 + aw4 * bi4;
  const tx = aw0 * bi6 + aw3 * bi7 + aw6;
  const ty = aw1 * bi6 + aw4 * bi7 + aw7;

  const off = slot * 6;
  out[off + 0] = a;
  out[off + 1] = b;
  out[off + 2] = c;
  out[off + 3] = d;
  out[off + 4] = tx;
  out[off + 5] = ty;
}

