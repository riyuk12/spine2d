/**
 * WebGL2 backend — fallback for environments without WebGPU.
 *
 * Implements the same `IBackend` interface as WebGPU so the upstream
 * `Renderer` can swap them transparently.
 *
 * High level:
 *   1. `init` acquires a WebGL2 context, compiles the three programs
 *      (skinned / sprite / debug-line), and sets up VAOs over a shared
 *      growing VBO + IBO pair.
 *   2. `loadAtlas` uploads a bitmap and caches the resulting WebGLTexture.
 *   3. `uploadMesh` appends to the shared VBO/IBO and returns a packed
 *      handle (vOff << 16 | iOff >> 1) matching the WebGPU contract.
 *   4. `setBoneMatrices` writes the rgba32f (or rgba16f fallback) bone
 *      texture via `texSubImage2D`.
 *   5. `drawScene`:
 *      a. updates camera uniform per program,
 *      b. asks the BatchBuilder to fuse commands,
 *      c. for each batch: binds program/atlas/bone-tex/blend, then issues
 *         one `drawElements` per fused command (no MultiDraw in baseline
 *         WebGL2).
 *
 * Differences from the WebGPU backend:
 *   - No indirect draws — we issue per-command `drawElements`.
 *   - The bone-base offset is set as a uniform per draw (WebGPU smuggles
 *     it through `firstInstance`).
 *   - Three VAOs back the three pipeline vertex layouts, all bound to
 *     the same VBO/IBO pair so swaps are cheap.
 *
 * Zero per-frame allocations: every scratch array is preallocated.
 */

import {
  type AtlasUploadOpts,
  type BlendMode,
  type IBackend,
  type PipelineKind,
  type Scene,
  BONE_TEX_WIDTH,
  FLOATS_PER_MATRIX_PADDED,
  SPRITE_VERTEX_STRIDE,
  VERTEX_STRIDE,
} from '../types.js';
import { BatchBuilder } from '../batch-builder.js';

/* ------------------------------------------------------------------ */
/*  Embedded GLSL sources                                             */
/* ------------------------------------------------------------------ */

const SKINNED_VS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

layout(location = 0) in vec2 a_position;
layout(location = 1) in vec2 a_uv;
layout(location = 2) in uvec4 a_boneIdx;
layout(location = 3) in vec4 a_weight;

uniform mat4 u_viewProj;
uniform sampler2D u_boneTex;
uniform int u_boneBase;

out vec2 v_uv;

const int BONE_TEX_WIDTH = 256;
const int TEXELS_PER_MATRIX = 2;

void sampleBone(in uint idx, out vec2 m0, out vec2 m1, out vec2 m2) {
  int base = (int(idx) + u_boneBase) * TEXELS_PER_MATRIX;
  int col0 = base % BONE_TEX_WIDTH;
  int row0 = base / BONE_TEX_WIDTH;
  vec4 t0 = texelFetch(u_boneTex, ivec2(col0,     row0), 0);
  vec4 t1 = texelFetch(u_boneTex, ivec2(col0 + 1, row0), 0);
  m0 = vec2(t0.x, t0.y);
  m1 = vec2(t0.z, t0.w);
  m2 = vec2(t1.x, t1.y);
}

vec2 applyAffine(vec2 m0, vec2 m1, vec2 m2, vec2 p) {
  return m0 * p.x + m1 * p.y + m2;
}

void main() {
  vec2 a0, b0, c0;
  vec2 a1, b1, c1;
  vec2 a2, b2, c2;
  vec2 a3, b3, c3;
  sampleBone(a_boneIdx.x, a0, b0, c0);
  sampleBone(a_boneIdx.y, a1, b1, c1);
  sampleBone(a_boneIdx.z, a2, b2, c2);
  sampleBone(a_boneIdx.w, a3, b3, c3);

  vec2 p0 = applyAffine(a0, b0, c0, a_position);
  vec2 p1 = applyAffine(a1, b1, c1, a_position);
  vec2 p2 = applyAffine(a2, b2, c2, a_position);
  vec2 p3 = applyAffine(a3, b3, c3, a_position);

  vec2 world = p0 * a_weight.x
             + p1 * a_weight.y
             + p2 * a_weight.z
             + p3 * a_weight.w;

  gl_Position = u_viewProj * vec4(world, 0.0, 1.0);
  v_uv = a_uv;
}
`;

const SKINNED_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 v_uv;
uniform sampler2D u_atlas;

out vec4 outColor;

void main() {
  vec4 c = texture(u_atlas, v_uv);
  if (c.a < 0.001) discard;
  outColor = c;
}
`;

const SPRITE_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_position;
layout(location = 1) in vec2 a_uv;
layout(location = 2) in vec4 a_color;

uniform mat4 u_viewProj;

out vec2 v_uv;
out vec4 v_color;

void main() {
  gl_Position = u_viewProj * vec4(a_position, 0.0, 1.0);
  v_uv = a_uv;
  v_color = a_color;
}
`;

const SPRITE_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;

in vec2 v_uv;
in vec4 v_color;

uniform sampler2D u_atlas;
out vec4 outColor;

void main() {
  vec4 c = texture(u_atlas, v_uv) * v_color;
  if (c.a < 0.001) discard;
  outColor = c;
}
`;

const DEBUG_VS = /* glsl */ `#version 300 es
precision highp float;

layout(location = 0) in vec2 a_position;
layout(location = 1) in vec4 a_color;

uniform mat4 u_viewProj;

out vec4 v_color;

void main() {
  gl_Position = u_viewProj * vec4(a_position, 0.0, 1.0);
  v_color = a_color;
}
`;

const DEBUG_FS = /* glsl */ `#version 300 es
precision highp float;

in vec4 v_color;
out vec4 outColor;

void main() {
  outColor = v_color;
}
`;

/* ------------------------------------------------------------------ */
/*  Internal structures                                               */
/* ------------------------------------------------------------------ */

interface ProgramInfo {
  program: WebGLProgram;
  uViewProj: WebGLUniformLocation | null;
  uAtlas: WebGLUniformLocation | null;
  uBoneTex: WebGLUniformLocation | null;
  uBoneBase: WebGLUniformLocation | null;
}

const DEBUG_VERTEX_STRIDE = 12;

/* ------------------------------------------------------------------ */
/*  Backend                                                           */
/* ------------------------------------------------------------------ */

export class WebGL2Backend implements IBackend {
  readonly kind = 'webgl2' as const;

  private _gl: WebGL2RenderingContext | null = null;
  private _canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  private _dpr = 1;

  /* Programs / VAOs. */
  private _skinnedProg: ProgramInfo | null = null;
  private _spriteProg: ProgramInfo | null = null;
  private _debugProg: ProgramInfo | null = null;
  private _skinnedVAO: WebGLVertexArrayObject | null = null;
  private _spriteVAO: WebGLVertexArrayObject | null = null;
  private _debugVAO: WebGLVertexArrayObject | null = null;

  /* Shared mesh storage. */
  private _vbo: WebGLBuffer | null = null;
  private _ibo: WebGLBuffer | null = null;
  private _vertexBytesUsed = 0;
  private _indexBytesUsed = 0;
  private _vertexCapacity = 0;
  private _indexCapacity = 0;

  /* Atlas registry. */
  private readonly _atlases = new Map<number, WebGLTexture>();
  private _nextAtlasId = 1;

  /* Bone matrix texture. */
  private _boneTex: WebGLTexture | null = null;
  private _boneTexHeight = 0;
  private _boneStaging: Float32Array | null = null;
  /** True if RGBA32F is renderable+sampleable; if false, falls back to RGBA16F. */
  private _boneTexInternalFormat: GLenum = 0;
  private _boneTexType: GLenum = 0;
  /** Float16 view used for RGBA16F upload path. */
  private _boneStagingF16: Uint16Array | null = null;

  /* Cached camera matrix for cheap re-bind detection. We compare by
     reference; if the caller passes the same array, we still re-upload
     because contents may have changed. */
  private _lastViewProj: Float32Array | null = null;

  /* Currently-bound state — cached so we elide redundant calls. */
  private _curProgram: WebGLProgram | null = null;
  private _curVAO: WebGLVertexArrayObject | null = null;
  private _curAtlas: WebGLTexture | null = null;
  private _curBlend: BlendMode | null = null;

  /* Helpers. */
  private readonly _batches = new BatchBuilder();

  /* -------------------------------------------------------------- */
  /*  init                                                          */
  /* -------------------------------------------------------------- */

  async init(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<void> {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    }) as WebGL2RenderingContext | null;

    if (!gl) throw new Error('[webgl2] context creation failed');

    this._gl = gl;
    this._canvas = canvas;

    // EXT_color_buffer_float makes RGBA32F renderable and (in practice)
    // sampleable in WebGL2 contexts. If absent we fall back to RGBA16F
    // — acceptable precision for affine bone matrices in unit-ish ranges.
    const hasFloat32 = gl.getExtension('EXT_color_buffer_float') !== null;
    // OES_texture_float_linear isn't required here because we use texelFetch
    // (no filtering) for bone matrices.
    if (hasFloat32) {
      this._boneTexInternalFormat = gl.RGBA32F;
      this._boneTexType = gl.FLOAT;
    } else {
      this._boneTexInternalFormat = gl.RGBA16F;
      this._boneTexType = gl.HALF_FLOAT;
    }

    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    applyBlend(gl, 'normal');
    this._curBlend = 'normal';

    // Compile programs.
    this._skinnedProg = makeProgram(gl, SKINNED_VS, SKINNED_FS, 'skinned');
    this._spriteProg = makeProgram(gl, SPRITE_VS, SPRITE_FS, 'sprite');
    this._debugProg = makeProgram(gl, DEBUG_VS, DEBUG_FS, 'debug');

    // Allocate shared mesh buffers. Grown lazily on overflow.
    this._growVertexBuffer(1 << 20); // 1 MiB
    this._growIndexBuffer(1 << 18); // 256 KiB → 128k indices

    // Create per-pipeline VAOs over the shared VBO/IBO. The attribute
    // configuration is captured once here so per-frame draws only flip VAOs.
    this._skinnedVAO = this._makeSkinnedVAO();
    this._spriteVAO = this._makeSpriteVAO();
    this._debugVAO = this._makeDebugVAO();

    // Pre-allocate the bone texture (128 bones to start).
    this._ensureBoneTexture(128);

    // Bind atlas to texture unit 0, bone-tex to unit 1 once.
    // Programs were configured with these sampler bindings in makeProgram.
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this._boneTex);
    gl.activeTexture(gl.TEXTURE0);
  }

  /* -------------------------------------------------------------- */
  /*  Atlas                                                         */
  /* -------------------------------------------------------------- */

  loadAtlas(bitmap: ImageBitmap, opts: AtlasUploadOpts = {}): number {
    const gl = this._require();
    const id = this._nextAtlasId++;
    const tex = gl.createTexture();
    if (!tex) throw new Error('[webgl2] texture alloc failed');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    const mipmaps = opts.mipmaps !== false;
    if (mipmaps) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this._atlases.set(id, tex);
    // Re-bind the previously-current atlas (if any) on unit 0 so we don't
    // leave the freshly-loaded texture as "current". We just invalidate.
    this._curAtlas = null;
    return id;
  }

  /* -------------------------------------------------------------- */
  /*  Bones                                                         */
  /* -------------------------------------------------------------- */

  setBoneMatrices(matrices: Float32Array, boneCount: number): void {
    const gl = this._require();
    this._ensureBoneTexture(boneCount);
    const staging = this._boneStaging!;

    // Repack 6-float affine → 8-float padded.
    for (let i = 0; i < boneCount; i++) {
      const s = i * 6;
      const d = i * FLOATS_PER_MATRIX_PADDED;
      staging[d + 0] = matrices[s + 0]!;
      staging[d + 1] = matrices[s + 1]!;
      staging[d + 2] = matrices[s + 2]!;
      staging[d + 3] = matrices[s + 3]!;
      staging[d + 4] = matrices[s + 4]!;
      staging[d + 5] = matrices[s + 5]!;
      staging[d + 6] = 0;
      staging[d + 7] = 0;
    }

    const matricesPerRow = BONE_TEX_WIDTH / 2;
    const rowsTouched = Math.ceil(boneCount / matricesPerRow);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this._boneTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);

    if (this._boneTexType === gl.FLOAT) {
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        BONE_TEX_WIDTH,
        rowsTouched,
        gl.RGBA,
        gl.FLOAT,
        staging,
        0,
      );
    } else {
      // RGBA16F path: pack the same staging floats into a Uint16 half-float view.
      const f16 = this._boneStagingF16!;
      const total = rowsTouched * BONE_TEX_WIDTH * 4;
      for (let i = 0; i < total; i++) f16[i] = floatToHalf(staging[i] ?? 0);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        BONE_TEX_WIDTH,
        rowsTouched,
        gl.RGBA,
        gl.HALF_FLOAT,
        f16,
        0,
      );
    }
    // Restore unit 0 for subsequent atlas binds.
    gl.activeTexture(gl.TEXTURE0);
  }

  /* -------------------------------------------------------------- */
  /*  Mesh upload                                                   */
  /* -------------------------------------------------------------- */

  uploadMesh(vertices: ArrayBufferView, indices: Uint16Array): number {
    const gl = this._require();

    const vOff = this._vertexBytesUsed;
    const vSize = vertices.byteLength;
    if (vOff + vSize > this._vertexCapacity) {
      this._growVertexBuffer(Math.max(this._vertexCapacity * 2, vOff + vSize));
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bufferSubData(
      gl.ARRAY_BUFFER,
      vOff,
      new Uint8Array(vertices.buffer, vertices.byteOffset, vSize),
    );
    this._vertexBytesUsed = vOff + alignUp(vSize, 4);

    const iOff = this._indexBytesUsed;
    const iSize = indices.byteLength;
    if (iOff + iSize > this._indexCapacity) {
      this._growIndexBuffer(Math.max(this._indexCapacity * 2, iOff + iSize));
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ibo);
    gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, iOff, indices);
    this._indexBytesUsed = iOff + alignUp(iSize, 4);

    // Invalidate cached VAO — VAO captures the IBO binding, so re-binding
    // ELEMENT_ARRAY_BUFFER here without an active VAO is fine, but our
    // cached state must reflect "no VAO bound".
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);

    // Same packed handle as the WebGPU backend.
    return (vOff << 16) | (iOff >>> 1);
  }

  /* -------------------------------------------------------------- */
  /*  Resize / destroy                                              */
  /* -------------------------------------------------------------- */

  resize(width: number, height: number, dpr = 1): void {
    if (!this._canvas) return;
    this._dpr = dpr;
    const pxW = Math.max(1, Math.floor(width * dpr));
    const pxH = Math.max(1, Math.floor(height * dpr));
    (this._canvas as HTMLCanvasElement).width = pxW;
    (this._canvas as HTMLCanvasElement).height = pxH;
    this._gl?.viewport(0, 0, pxW, pxH);
  }

  destroy(): void {
    const gl = this._gl;
    if (!gl) return;
    for (const tex of this._atlases.values()) gl.deleteTexture(tex);
    this._atlases.clear();
    if (this._boneTex) gl.deleteTexture(this._boneTex);
    if (this._vbo) gl.deleteBuffer(this._vbo);
    if (this._ibo) gl.deleteBuffer(this._ibo);
    if (this._skinnedVAO) gl.deleteVertexArray(this._skinnedVAO);
    if (this._spriteVAO) gl.deleteVertexArray(this._spriteVAO);
    if (this._debugVAO) gl.deleteVertexArray(this._debugVAO);
    if (this._skinnedProg) gl.deleteProgram(this._skinnedProg.program);
    if (this._spriteProg) gl.deleteProgram(this._spriteProg.program);
    if (this._debugProg) gl.deleteProgram(this._debugProg.program);
    this._boneTex = null;
    this._vbo = null;
    this._ibo = null;
    this._skinnedVAO = null;
    this._spriteVAO = null;
    this._debugVAO = null;
    this._skinnedProg = null;
    this._spriteProg = null;
    this._debugProg = null;
    this._gl = null;
    this._canvas = null;
  }

  /* -------------------------------------------------------------- */
  /*  Draw                                                          */
  /* -------------------------------------------------------------- */

  drawScene(scene: Scene, _time: number): void {
    const gl = this._require();

    // Clear.
    gl.clearColor(
      scene.clearColor[0],
      scene.clearColor[1],
      scene.clearColor[2],
      scene.clearColor[3],
    );
    gl.clear(gl.COLOR_BUFFER_BIT);

    // Cache the viewProj reference; we upload it lazily on first program use this frame.
    this._lastViewProj = scene.viewProj;

    // Fuse commands.
    this._batches.build(scene.commands, scene.commandCount);
    if (this._batches.batchCount === 0) return;

    // Reset state cache at start of frame so first batch always sets things.
    this._curProgram = null;
    this._curVAO = null;
    this._curAtlas = null;

    // Track per-program viewProj uploads (one per program per frame).
    let skinnedVPUploaded = false;
    let spriteVPUploaded = false;
    let debugVPUploaded = false;

    const indirect = this._batches.indirect;

    for (let bi = 0; bi < this._batches.batchCount; bi++) {
      const batch = this._batches.batches[bi]!;
      const progInfo = this._programFor(batch.pipeline);
      const vao = this._vaoFor(batch.pipeline);

      if (this._curProgram !== progInfo.program) {
        gl.useProgram(progInfo.program);
        this._curProgram = progInfo.program;
        // Upload viewProj once per program per frame.
        if (batch.pipeline === 'skinned' && !skinnedVPUploaded) {
          gl.uniformMatrix4fv(progInfo.uViewProj, false, this._lastViewProj!);
          skinnedVPUploaded = true;
        } else if (batch.pipeline === 'sprite' && !spriteVPUploaded) {
          gl.uniformMatrix4fv(progInfo.uViewProj, false, this._lastViewProj!);
          spriteVPUploaded = true;
        } else if (batch.pipeline === 'debug-line' && !debugVPUploaded) {
          gl.uniformMatrix4fv(progInfo.uViewProj, false, this._lastViewProj!);
          debugVPUploaded = true;
        } else {
          // Program already had viewProj uploaded earlier this frame.
          gl.uniformMatrix4fv(progInfo.uViewProj, false, this._lastViewProj!);
        }
      }

      if (this._curVAO !== vao) {
        gl.bindVertexArray(vao);
        this._curVAO = vao;
      }

      if (this._curBlend !== batch.blendMode) {
        applyBlend(gl, batch.blendMode);
        this._curBlend = batch.blendMode;
      }

      // Bind atlas on unit 0 (debug-line has no texture sampler).
      if (batch.pipeline !== 'debug-line') {
        const atlas = this._atlases.get(batch.atlasId);
        if (!atlas) throw new Error(`[webgl2] unknown atlas ${batch.atlasId}`);
        if (this._curAtlas !== atlas) {
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, atlas);
          this._curAtlas = atlas;
        }
      }

      // Per-command draws. The indirect buffer was filled by BatchBuilder
      // with [indexCount, instanceCount=1, firstIndex, baseVertex=0, boneBase].
      const isLines = batch.pipeline === 'debug-line';
      const primitive = isLines ? gl.LINES : gl.TRIANGLES;
      const recordStride = 5;
      for (let d = 0; d < batch.drawCount; d++) {
        const off = (batch.indirectOffset + d) * recordStride;
        const indexCount = indirect[off + 0]!;
        const firstIndex = indirect[off + 2]!;
        const boneBase = indirect[off + 4]!;

        if (batch.pipeline === 'skinned' && progInfo.uBoneBase) {
          gl.uniform1i(progInfo.uBoneBase, boneBase | 0);
        }

        gl.drawElements(
          primitive,
          indexCount,
          gl.UNSIGNED_SHORT,
          firstIndex * 2,
        );
      }
    }

    // Leave the VAO unbound so other consumers don't accidentally mutate ours.
    gl.bindVertexArray(null);
    this._curVAO = null;
  }

  /* -------------------------------------------------------------- */
  /*  VAO construction                                              */
  /* -------------------------------------------------------------- */

  private _makeSkinnedVAO(): WebGLVertexArrayObject {
    const gl = this._require();
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('[webgl2] VAO alloc failed');
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ibo);

    // loc 0: position f16x2 (HALF_FLOAT, 2 components) — 4 bytes
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.HALF_FLOAT, false, VERTEX_STRIDE, 0);
    // loc 1: uv u16x2 normalized — 4 bytes
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.UNSIGNED_SHORT, true, VERTEX_STRIDE, 4);
    // loc 2: boneIdx u8x4 (integer attribute)
    gl.enableVertexAttribArray(2);
    gl.vertexAttribIPointer(2, 4, gl.UNSIGNED_BYTE, VERTEX_STRIDE, 8);
    // loc 3: weight u8x4 unorm
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.UNSIGNED_BYTE, true, VERTEX_STRIDE, 12);

    gl.bindVertexArray(null);
    return vao;
  }

  private _makeSpriteVAO(): WebGLVertexArrayObject {
    const gl = this._require();
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('[webgl2] VAO alloc failed');
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ibo);

    // loc 0: position f32x2
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, SPRITE_VERTEX_STRIDE, 0);
    // loc 1: uv f32x2
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, SPRITE_VERTEX_STRIDE, 8);
    // loc 2: color u8x4 unorm
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, SPRITE_VERTEX_STRIDE, 16);

    gl.bindVertexArray(null);
    return vao;
  }

  private _makeDebugVAO(): WebGLVertexArrayObject {
    const gl = this._require();
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('[webgl2] VAO alloc failed');
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._vbo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this._ibo);

    // loc 0: position f32x2
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, DEBUG_VERTEX_STRIDE, 0);
    // loc 1: color u8x4 unorm
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, DEBUG_VERTEX_STRIDE, 8);

    gl.bindVertexArray(null);
    return vao;
  }

  private _programFor(kind: PipelineKind): ProgramInfo {
    switch (kind) {
      case 'skinned':
        return this._skinnedProg!;
      case 'sprite':
        return this._spriteProg!;
      case 'debug-line':
        return this._debugProg!;
    }
  }

  private _vaoFor(kind: PipelineKind): WebGLVertexArrayObject {
    switch (kind) {
      case 'skinned':
        return this._skinnedVAO!;
      case 'sprite':
        return this._spriteVAO!;
      case 'debug-line':
        return this._debugVAO!;
    }
  }

  /* -------------------------------------------------------------- */
  /*  Buffer growth                                                 */
  /* -------------------------------------------------------------- */

  private _growVertexBuffer(newCapacity: number): void {
    const gl = this._require();
    if (this._vbo) gl.deleteBuffer(this._vbo);
    const buf = gl.createBuffer();
    if (!buf) throw new Error('[webgl2] VBO alloc failed');
    this._vbo = buf;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, newCapacity, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this._vertexCapacity = newCapacity;
    this._vertexBytesUsed = 0;
    // If VAOs already exist they captured the old VBO reference. Rebuild.
    if (this._skinnedVAO) {
      gl.deleteVertexArray(this._skinnedVAO);
      this._skinnedVAO = this._makeSkinnedVAO();
    }
    if (this._spriteVAO) {
      gl.deleteVertexArray(this._spriteVAO);
      this._spriteVAO = this._makeSpriteVAO();
    }
    if (this._debugVAO) {
      gl.deleteVertexArray(this._debugVAO);
      this._debugVAO = this._makeDebugVAO();
    }
  }

  private _growIndexBuffer(newCapacity: number): void {
    const gl = this._require();
    if (this._ibo) gl.deleteBuffer(this._ibo);
    const buf = gl.createBuffer();
    if (!buf) throw new Error('[webgl2] IBO alloc failed');
    this._ibo = buf;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, newCapacity, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
    this._indexCapacity = newCapacity;
    this._indexBytesUsed = 0;
    // VAOs capture IBO binding too.
    if (this._skinnedVAO) {
      gl.deleteVertexArray(this._skinnedVAO);
      this._skinnedVAO = this._makeSkinnedVAO();
    }
    if (this._spriteVAO) {
      gl.deleteVertexArray(this._spriteVAO);
      this._spriteVAO = this._makeSpriteVAO();
    }
    if (this._debugVAO) {
      gl.deleteVertexArray(this._debugVAO);
      this._debugVAO = this._makeDebugVAO();
    }
  }

  /* -------------------------------------------------------------- */
  /*  Bone texture                                                  */
  /* -------------------------------------------------------------- */

  private _ensureBoneTexture(boneCount: number): void {
    const matricesPerRow = BONE_TEX_WIDTH / 2;
    const rowsNeeded = Math.max(1, Math.ceil(boneCount / matricesPerRow));
    let h = 1;
    while (h < rowsNeeded) h *= 2;

    if (this._boneTex && h <= this._boneTexHeight) {
      const needed = boneCount * FLOATS_PER_MATRIX_PADDED;
      if (!this._boneStaging || this._boneStaging.length < needed) {
        this._boneStaging = new Float32Array(h * matricesPerRow * FLOATS_PER_MATRIX_PADDED);
        if (this._boneTexType !== this._gl!.FLOAT) {
          this._boneStagingF16 = new Uint16Array(this._boneStaging.length);
        }
      }
      return;
    }

    const gl = this._require();
    if (this._boneTex) gl.deleteTexture(this._boneTex);
    const tex = gl.createTexture();
    if (!tex) throw new Error('[webgl2] bone tex alloc failed');
    this._boneTex = tex;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      this._boneTexInternalFormat,
      BONE_TEX_WIDTH,
      h,
      0,
      gl.RGBA,
      this._boneTexType,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
    this._boneTexHeight = h;
    this._boneStaging = new Float32Array(h * matricesPerRow * FLOATS_PER_MATRIX_PADDED);
    if (this._boneTexType !== gl.FLOAT) {
      this._boneStagingF16 = new Uint16Array(this._boneStaging.length);
    }
  }

  /* -------------------------------------------------------------- */

  private _require(): WebGL2RenderingContext {
    if (!this._gl) throw new Error('[webgl2] not initialized');
    return this._gl;
  }
}

/* ------------------------------------------------------------------ */
/*  Program helpers                                                   */
/* ------------------------------------------------------------------ */

function makeProgram(
  gl: WebGL2RenderingContext,
  vsSource: string,
  fsSource: string,
  label: string,
): ProgramInfo {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSource, `${label}.vs`);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSource, `${label}.fs`);
  const program = gl.createProgram();
  if (!program) throw new Error(`[webgl2] program alloc failed (${label})`);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(`[webgl2] program link failed (${label}): ${log ?? ''}`);
  }
  // Shaders are no longer needed once linked.
  gl.detachShader(program, vs);
  gl.detachShader(program, fs);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  const info: ProgramInfo = {
    program,
    uViewProj: gl.getUniformLocation(program, 'u_viewProj'),
    uAtlas: gl.getUniformLocation(program, 'u_atlas'),
    uBoneTex: gl.getUniformLocation(program, 'u_boneTex'),
    uBoneBase: gl.getUniformLocation(program, 'u_boneBase'),
  };

  // Bind samplers to fixed texture units: atlas → unit 0, bone-tex → unit 1.
  gl.useProgram(program);
  if (info.uAtlas) gl.uniform1i(info.uAtlas, 0);
  if (info.uBoneTex) gl.uniform1i(info.uBoneTex, 1);
  gl.useProgram(null);

  return info;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: GLenum,
  source: string,
  label: string,
): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error(`[webgl2] shader alloc failed (${label})`);
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`[webgl2] shader compile failed (${label}): ${log ?? ''}`);
  }
  return sh;
}

/* ------------------------------------------------------------------ */
/*  Blend state                                                       */
/* ------------------------------------------------------------------ */

function applyBlend(gl: WebGL2RenderingContext, mode: BlendMode): void {
  // Match WebGPU semantics. All inputs are premultiplied.
  switch (mode) {
    case 'additive':
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE);
      gl.blendEquation(gl.FUNC_ADD);
      return;
    case 'multiply':
      gl.blendFuncSeparate(gl.DST_COLOR, gl.ZERO, gl.DST_ALPHA, gl.ZERO);
      gl.blendEquation(gl.FUNC_ADD);
      return;
    case 'screen':
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ONE, gl.ONE_MINUS_SRC_COLOR);
      gl.blendEquation(gl.FUNC_ADD);
      return;
    case 'normal':
    default:
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.blendEquation(gl.FUNC_ADD);
      return;
  }
}

/* ------------------------------------------------------------------ */
/*  Misc helpers                                                      */
/* ------------------------------------------------------------------ */

function alignUp(n: number, align: number): number {
  return (n + align - 1) & ~(align - 1);
}

/**
 * IEEE-754 float32 → float16 conversion. Used for the RGBA16F bone-texture
 * fallback path. Allocates nothing (uses module-level scratch buffers).
 */
const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);

function floatToHalf(f: number): number {
  _f32[0] = f;
  const x = _u32[0]!;
  const sign = (x >>> 16) & 0x8000;
  let mant = x & 0x007fffff;
  let exp = (x >>> 23) & 0xff;

  if (exp === 0xff) {
    // Inf / NaN.
    return sign | 0x7c00 | (mant !== 0 ? 0x0200 : 0);
  }
  // Re-bias exponent from 127 → 15.
  exp = exp - 127 + 15;
  if (exp >= 0x1f) {
    // Overflow → Inf.
    return sign | 0x7c00;
  }
  if (exp <= 0) {
    // Subnormal or underflow.
    if (exp < -10) return sign;
    mant = (mant | 0x00800000) >>> (1 - exp);
    // Round to nearest even.
    if (mant & 0x00001000) mant += 0x00002000;
    return sign | (mant >>> 13);
  }
  // Round mantissa to nearest even.
  if (mant & 0x00001000) {
    mant += 0x00002000;
    if (mant & 0x00800000) {
      mant = 0;
      exp += 1;
      if (exp >= 0x1f) return sign | 0x7c00;
    }
  }
  return sign | (exp << 10) | (mant >>> 13);
}
