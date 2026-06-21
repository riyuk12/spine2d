/**
 * Public types for @s2d/renderer.
 *
 * The renderer's job is to consume a `Scene` of pre-built rigged elements
 * plus a flat `boneMatrices` array each frame, and rasterize. All heavy
 * data (vertex/index buffers, textures) is uploaded once at load.
 *
 * Two backends (WebGPU primary, WebGL2 fallback) implement `IBackend`.
 * The top-level `Renderer` picks one at boot.
 */

/* ------------------------------------------------------------------ */
/*  Geometry & atlas                                                  */
/* ------------------------------------------------------------------ */

/** Vertex layout for skinned meshes — 16 bytes per vertex.
 *
 *   pos     : f32  × 2   (8 bytes)
 *   uv      : f32  × 2   (8 bytes — packed into the same chunk via half-floats?
 *                          no: keep as f32 for v1; tighten in a follow-up)
 *
 * Note: the doc-string above describes the *fat* layout we currently use
 * (24 bytes). The minimal 16-byte layout from the plan is:
 *
 *   pos       : f16 × 2   (4 bytes) — half-precision
 *   uv        : u16 × 2   (4 bytes) — unorm
 *   boneIdx   : u8  × 4   (4 bytes)
 *   weight    : u8  × 4   (4 bytes) — unorm, sums to 255
 *
 * We expose `VERTEX_STRIDE` as the source of truth so the batch builder
 * and shaders stay in sync.
 */
export const VERTEX_STRIDE = 16;

/** Offsets into a single 16-byte skinned vertex. */
export const VERTEX_OFFSET = Object.freeze({
  /** f16 × 2 */ position: 0,
  /** u16 × 2 */ uv: 4,
  /** u8  × 4 */ boneIdx: 8,
  /** u8  × 4 */ weight: 12,
});

/** Vertex layout for the unskinned sprite pipeline. 20 bytes per vertex.
 *
 *   pos    : f32 × 2  (8)
 *   uv     : f32 × 2  (8)
 *   color  : u8  × 4  (4) — premultiplied
 */
export const SPRITE_VERTEX_STRIDE = 20;

/** Atlas page (one GPU texture, possibly mip-mapped). */
export interface AtlasPage {
  /** Stable id assigned at load time. */
  readonly id: number;
  readonly width: number;
  readonly height: number;
  /** Backend-specific texture handle (GPUTexture | WebGLTexture | …). */
  readonly handle: unknown;
}

/** Blend modes supported by the renderer. */
export type BlendMode = 'normal' | 'additive' | 'multiply' | 'screen';

/* ------------------------------------------------------------------ */
/*  Draw commands & batches                                           */
/* ------------------------------------------------------------------ */

/**
 * A single thing the scene wants drawn this frame. Produced by upstream
 * systems (mesh+skinning, sprite slot) and submitted to the batch builder.
 *
 * The batch builder groups consecutive commands that share
 * (pipeline, atlasId, blendMode) into one `BatchInfo`.
 *
 * `DrawCommand` is a *value* struct; the builder copies the bits it needs
 * into pre-allocated arrays, so the source `DrawCommand` may be pooled
 * and reused next frame.
 */
export interface DrawCommand {
  /** Which GPU pipeline to use. */
  pipeline: PipelineKind;
  /** Atlas page id. Commands targeting the same atlas may batch. */
  atlasId: number;
  /** Blend mode. Different blend = different pipeline variant = no batch. */
  blendMode: BlendMode;
  /** Offset (in bytes) into the shared vertex buffer. */
  vertexOffset: number;
  /** Offset (in *indices*, not bytes) into the shared index buffer. */
  indexOffset: number;
  /** Triangle count × 3 = index count for this draw. */
  indexCount: number;
  /** First-bone offset in the bone matrix texture (this rig's base row). */
  boneBase: number;
  /** Z-order key; lower = behind. Ties broken by submission order. */
  sortKey: number;
}

export type PipelineKind = 'skinned' | 'sprite' | 'debug-line';

/**
 * A contiguous run of DrawCommands sharing pipeline + atlas + blend.
 * Encoded into one `drawIndexedIndirect` call in WebGPU; one
 * `drawElementsInstanced` (or a tight loop) in WebGL2.
 */
export interface BatchInfo {
  pipeline: PipelineKind;
  atlasId: number;
  blendMode: BlendMode;
  /** Number of DrawCommands fused into this batch. */
  drawCount: number;
  /** Index into the indirect buffer (in indirect-records, not bytes). */
  indirectOffset: number;
  /** First index of the first sub-draw. */
  firstIndex: number;
  /** Sum of indexCount over all fused commands. */
  totalIndexCount: number;
}

/** Pipeline descriptor — the cache key for the WebGPU pipeline cache. */
export interface PipelineDescriptor {
  kind: PipelineKind;
  blendMode: BlendMode;
  /** Color attachment format; lets us re-use pipelines across canvases. */
  colorFormat: GPUTextureFormat;
  /** Sample count (1 = no MSAA). */
  sampleCount: number;
}

/* ------------------------------------------------------------------ */
/*  Scene                                                             */
/* ------------------------------------------------------------------ */

/**
 * What the renderer needs to draw a frame. Upstream owns the buffers and
 * passes them by reference. The renderer must not mutate them.
 */
export interface Scene {
  /** Camera view-projection matrix (mat4, 16 floats). */
  viewProj: Float32Array;
  /** Viewport in CSS pixels. */
  viewport: { width: number; height: number };
  /** Background clear color, premultiplied. */
  clearColor: readonly [number, number, number, number];
  /** Draw commands in submission order. The batch builder will sort/group. */
  commands: readonly DrawCommand[];
  /** Active command count (allows reuse of an oversized array). */
  commandCount: number;
}

/* ------------------------------------------------------------------ */
/*  Backend interface                                                 */
/* ------------------------------------------------------------------ */

/**
 * Backend contract. Both WebGPU and WebGL2 implementations satisfy this so
 * the top-level `Renderer` can swap them without conditional logic.
 *
 * All methods are synchronous after `init`. `init` is async because device
 * acquisition is async on WebGPU.
 */
export interface IBackend {
  readonly kind: 'webgpu' | 'webgl2';

  init(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<void>;

  /** Upload an atlas page; returns a stable page id. */
  loadAtlas(bitmap: ImageBitmap, opts?: AtlasUploadOpts): number;

  /**
   * Replace the contents of the bone-matrix texture.
   *
   * `matrices` is a flat Float32Array of mat3-affine (6 floats per bone:
   * a, b, c, d, tx, ty — column-major 2×3 ignoring the [0,0,1] row).
   * We pad each matrix to 8 floats (= 2 rgba32f texels) for alignment.
   *
   * The backend may copy or upload in place; the array is owned by caller.
   */
  setBoneMatrices(matrices: Float32Array, boneCount: number): void;

  /** Upload static mesh geometry once at load. Returns a handle id. */
  uploadMesh(vertices: ArrayBufferView, indices: Uint16Array): number;

  /**
   * Overwrite an already-uploaded mesh's vertex bytes at the byte offset
   * encoded in `handle` (returned by `uploadMesh`). Used for dynamic
   * geometry whose topology is fixed but positions change per frame
   * (e.g. CPU-deformed wireframes). The new bytes must fit in the
   * originally-reserved region — caller is responsible for sizing.
   *
   * Optional: backends without dynamic-update support can omit it; the
   * caller must then accept buffer growth via repeated `uploadMesh`.
   */
  updateMeshVertices?(handle: number, vertices: ArrayBufferView): void;

  /** Submit a fully-batched frame. */
  drawScene(scene: Scene, time: number): void;

  resize(width: number, height: number, dpr?: number): void;

  destroy(): void;
}

export interface AtlasUploadOpts {
  /** Generate mipmaps. Default true. */
  mipmaps?: boolean;
  /** Label for debugging. */
  label?: string;
}

/* ------------------------------------------------------------------ */
/*  Top-level renderer interface                                      */
/* ------------------------------------------------------------------ */

export interface IRenderer {
  /** Backend chosen at init. Useful for capability gating in upstream code. */
  readonly backend: 'webgpu' | 'webgl2' | null;

  init(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<void>;
  loadAtlas(bitmap: ImageBitmap, opts?: AtlasUploadOpts): number;
  setBoneMatrices(matrices: Float32Array, boneCount: number): void;
  drawScene(scene: Scene, time: number): void;
  resize(width: number, height: number, dpr?: number): void;
  destroy(): void;
}

/* ------------------------------------------------------------------ */
/*  Bone texture packing constants                                    */
/* ------------------------------------------------------------------ */

/**
 * Bone matrix texture layout.
 *
 * Each affine matrix uses 6 floats but is padded to 8 (2 rgba32f texels)
 * so vertex shaders can fetch with two `textureLoad`s at fixed offsets.
 *
 * Texture is `rgba32float`, width = 256 texels = 128 matrices per row.
 * Height grows in powers of two as needed.
 */
export const BONE_TEX_WIDTH = 256;
export const TEXELS_PER_MATRIX = 2;
export const MATRICES_PER_ROW = BONE_TEX_WIDTH / TEXELS_PER_MATRIX; // 128
export const FLOATS_PER_MATRIX_PADDED = 8;

/**
 * Uniform-buffer bone palette layout. Each `mat3x3<f32>` takes 3 × 16-byte
 * columns in std140 (vec3 padded to vec4), so 12 floats / 48 bytes per
 * matrix. Max 64 bones → 3072 bytes total uniform buffer.
 */
export const MAX_BONES_UBO = 64;
export const FLOATS_PER_MAT3_PADDED = 12;
export const BONE_UBO_BYTES = MAX_BONES_UBO * FLOATS_PER_MAT3_PADDED * 4; // 3072
