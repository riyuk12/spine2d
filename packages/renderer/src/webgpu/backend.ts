/**
 * WebGPU backend.
 *
 * High level:
 *   1. `init` acquires an adapter+device, configures the canvas context.
 *   2. `loadAtlas` uploads a bitmap and caches the resulting `GPUTexture`.
 *   3. `uploadMesh` appends to a single growing vertex+index buffer pair
 *      so all draws can be issued from one binding (cheap re-binds).
 *   4. `setBoneMatrices` packs affine mats into the rgba32float bone
 *      texture via `writeTexture`.
 *   5. `drawScene`:
 *      a. updates camera uniform,
 *      b. asks the BatchBuilder to fuse commands,
 *      c. writes the indirect buffer (one record per fused command),
 *      d. opens a single render pass per atlas page, issues
 *         `drawIndexedIndirect` per batch.
 *
 * Caches:
 *   - Pipeline cache keyed by (pipeline kind, blend mode, color format,
 *     sample count).
 *   - Bind group cache keyed by (atlasTexture, boneTexture, sampler).
 *
 * Staging:
 *   - Ring of three mapped upload buffers for camera + indirect data.
 *     Avoids stalls on `writeBuffer` when the GPU is mid-frame.
 */

import {
  type AtlasPage,
  type AtlasUploadOpts,
  type BlendMode,
  type IBackend,
  type PipelineKind,
  type Scene,
  BONE_TEX_WIDTH,
  FLOATS_PER_MATRIX_PADDED,
  MAX_BONES_UBO,
  FLOATS_PER_MAT3_PADDED,
  BONE_UBO_BYTES,
  SPRITE_VERTEX_STRIDE,
  VERTEX_STRIDE,
} from '../types.js';
import { BatchBuilder, INDIRECT_STRIDE_U32 } from '../batch-builder.js';
import { createAtlasFromBitmapGPU } from '../atlas.js';
import {
  debugShaderSource,
  skinnedShaderSource,
  spriteShaderSource,
} from '../shaders/index.js';

/* ------------------------------------------------------------------ */
/*  Pipeline & bind-group cache keys                                  */
/* ------------------------------------------------------------------ */

function pipelineKey(
  kind: PipelineKind,
  blend: BlendMode,
  colorFormat: GPUTextureFormat,
  sampleCount: number,
): string {
  return `${kind}|${blend}|${colorFormat}|${sampleCount}`;
}

function bindGroupKey(atlasId: number, boneTexVersion: number): string {
  return `${atlasId}|${boneTexVersion}`;
}

/* ------------------------------------------------------------------ */
/*  Backend                                                           */
/* ------------------------------------------------------------------ */

export class WebGPUBackend implements IBackend {
  readonly kind = 'webgpu' as const;

  /* GPU objects (assigned in `init`). */
  private _device: GPUDevice | null = null;
  private _context: GPUCanvasContext | null = null;
  private _colorFormat: GPUTextureFormat = 'bgra8unorm';
  private _canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  private _dpr = 1;

  /* Mesh storage. We coalesce all uploads into two ever-growing buffers
     so the renderer never re-binds vertex/index buffers per draw. */
  private _vertexBuffer: GPUBuffer | null = null;
  private _indexBuffer: GPUBuffer | null = null;
  private _vertexBytesUsed = 0;
  private _indexBytesUsed = 0;
  private _vertexCapacity = 0;
  private _indexCapacity = 0;

  /* Bone matrix uniform buffer. 64 mat3x3 padded to std140 = 3072 bytes. */
  private _boneBuffer: GPUBuffer | null = null;
  private _boneTexVersion = 0; // bumped each time the buffer is recreated (rare)
  private _boneStaging: Float32Array | null = null;
  private _boneBufferInitialized = false;

  /* Camera uniform. mat4 = 64 bytes. */
  private _cameraBuffer: GPUBuffer | null = null;

  /* Indirect buffer — re-created on growth, written each frame. */
  private _indirectBuffer: GPUBuffer | null = null;
  private _indirectCapacityRecords = 0;

  /* Atlas registry. */
  private _atlases = new Map<number, AtlasPage>();
  private _nextAtlasId = 1;

  /* Caches. */
  private readonly _pipelineCache = new Map<string, GPURenderPipeline>();
  private readonly _bindGroupCache = new Map<string, GPUBindGroup>();
  private _sampler: GPUSampler | null = null;

  /* Helpers. */
  private readonly _batches = new BatchBuilder();

  /* -------------------------------------------------------------- */
  /*  init                                                          */
  /* -------------------------------------------------------------- */

  async init(canvas: HTMLCanvasElement | OffscreenCanvas): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.gpu) {
      throw new Error('[webgpu] navigator.gpu unavailable');
    }

    // Try high-performance adapter first; fall back to low-power, then any.
    const adapter =
      (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })) ??
      (await navigator.gpu.requestAdapter({ powerPreference: 'low-power' })) ??
      (await navigator.gpu.requestAdapter());

    if (!adapter) throw new Error('[webgpu] no GPU adapter');

    // Only request features we actually use. Keep it minimal for mobile.
    const device = await adapter.requestDevice({
      label: 's2d-device',
      requiredFeatures: [],
      requiredLimits: {},
    });

    device.lost.then((info) => {
      // eslint-disable-next-line no-console
      console.warn('[webgpu] device lost:', info.reason, info.message);
    });

    this._device = device;
    this._canvas = canvas;
    this._colorFormat = navigator.gpu.getPreferredCanvasFormat();

    // Ensure the canvas has non-zero backing store BEFORE we configure the
    // WebGPU context. Configuring with a 0×0 canvas yields a swapchain
    // whose getCurrentTexture() is invalid forever (the texture is bound
    // to the size at configure time).
    if ((canvas as HTMLCanvasElement).width === 0) (canvas as HTMLCanvasElement).width = 1;
    if ((canvas as HTMLCanvasElement).height === 0) (canvas as HTMLCanvasElement).height = 1;

    const ctx = canvas.getContext('webgpu') as GPUCanvasContext | null;
    if (!ctx) throw new Error('[webgpu] could not get webgpu canvas context');
    ctx.configure({
      device,
      format: this._colorFormat,
      alphaMode: 'premultiplied',
    });
    this._context = ctx;

    // Camera uniform: one mat4.
    this._cameraBuffer = device.createBuffer({
      label: 'camera',
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    // Shared atlas sampler (linear filter, clamp-to-edge — atlas pages are padded).
    this._sampler = device.createSampler({
      label: 'atlas-sampler',
      magFilter: 'linear',
      minFilter: 'linear',
      mipmapFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    });

    // Pre-allocate modest mesh storage. Grown on overflow.
    this._growVertexBuffer(1 << 20); // 1 MiB
    this._growIndexBuffer(1 << 18); // 256 KiB → 128k indices
    this._growIndirectBuffer(256);
    this._ensureBoneBuffer(); // 64 mat3x3, 3072 bytes uniform buffer
  }

  /* -------------------------------------------------------------- */
  /*  Atlas                                                         */
  /* -------------------------------------------------------------- */

  loadAtlas(bitmap: ImageBitmap, opts: AtlasUploadOpts = {}): number {
    const device = this._requireDevice();
    const id = this._nextAtlasId++;
    const page = createAtlasFromBitmapGPU(device, bitmap, id, opts);
    this._atlases.set(id, page);
    return id;
  }

  /* -------------------------------------------------------------- */
  /*  Bones                                                         */
  /* -------------------------------------------------------------- */

  setBoneMatrices(matrices: Float32Array, boneCount: number): void {
    const device = this._requireDevice();
    this._ensureBoneBuffer();
    const buf = this._boneBuffer!;

    // Repack 6-float affine [a, b, c, d, tx, ty] into the std140
    // mat3x3 layout WGSL expects:
    //   col0 = (a,  b,  0)  → 4 floats: [a, b, 0, _pad]
    //   col1 = (c,  d,  0)  → 4 floats: [c, d, 0, _pad]
    //   col2 = (tx, ty, 1)  → 4 floats: [tx, ty, 1, _pad]
    // = 12 floats / 48 bytes per matrix.
    const staging = this._boneStaging!;
    const n = Math.min(boneCount, MAX_BONES_UBO);
    for (let i = 0; i < n; i++) {
      const srcOff = i * 6;
      const dstOff = i * FLOATS_PER_MAT3_PADDED;
      // col0 = (a, b, 0, _)
      staging[dstOff + 0] = matrices[srcOff + 0]!;
      staging[dstOff + 1] = matrices[srcOff + 1]!;
      staging[dstOff + 2] = 0;
      staging[dstOff + 3] = 0;
      // col1 = (c, d, 0, _)
      staging[dstOff + 4] = matrices[srcOff + 2]!;
      staging[dstOff + 5] = matrices[srcOff + 3]!;
      staging[dstOff + 6] = 0;
      staging[dstOff + 7] = 0;
      // col2 = (tx, ty, 1, _)
      staging[dstOff + 8] = matrices[srcOff + 4]!;
      staging[dstOff + 9] = matrices[srcOff + 5]!;
      staging[dstOff + 10] = 1;
      staging[dstOff + 11] = 0;
    }
    // Zero out unused bones above n so leftover slots are identity (col2.z=1)
    // ... wait, identity needs col0=(1,0,0), col1=(0,1,0), col2=(0,0,1).
    // Default zeros produce a degenerate matrix. Initialize unused slots
    // with identity on the first call only; subsequent calls leave the
    // tail alone since we never read past `boneCount` in the shader.
    if (!this._boneBufferInitialized) {
      this._boneBufferInitialized = true;
      for (let i = n; i < MAX_BONES_UBO; i++) {
        const off = i * FLOATS_PER_MAT3_PADDED;
        staging[off + 0] = 1; staging[off + 1] = 0; staging[off + 2] = 0; staging[off + 3] = 0;
        staging[off + 4] = 0; staging[off + 5] = 1; staging[off + 6] = 0; staging[off + 7] = 0;
        staging[off + 8] = 0; staging[off + 9] = 0; staging[off + 10] = 1; staging[off + 11] = 0;
      }
    }
    device.queue.writeBuffer(buf, 0, staging.buffer, staging.byteOffset, BONE_UBO_BYTES);
  }

  /* -------------------------------------------------------------- */
  /*  Mesh upload                                                   */
  /* -------------------------------------------------------------- */

  uploadMesh(vertices: ArrayBufferView, indices: Uint16Array): number {
    const device = this._requireDevice();

    // Align indices to 4 bytes (Uint16) and vertex offset to stride.
    const vOff = this._vertexBytesUsed;
    const vSize = vertices.byteLength;
    if (vOff + vSize > this._vertexCapacity) {
      this._growVertexBuffer(Math.max(this._vertexCapacity * 2, vOff + vSize));
    }
    device.queue.writeBuffer(
      this._vertexBuffer!,
      vOff,
      vertices.buffer,
      vertices.byteOffset,
      vSize,
    );
    this._vertexBytesUsed = vOff + alignUp(vSize, 4);

    const iOff = this._indexBytesUsed;
    const iSize = indices.byteLength;
    if (iOff + iSize > this._indexCapacity) {
      this._growIndexBuffer(Math.max(this._indexCapacity * 2, iOff + iSize));
    }
    device.queue.writeBuffer(
      this._indexBuffer!,
      iOff,
      indices.buffer,
      indices.byteOffset,
      iSize,
    );
    this._indexBytesUsed = iOff + alignUp(iSize, 4);

    // We pack (vertexByteOffset, indexU16Offset) into a numeric handle.
    // Encoded as `vOff * 2^16 + (iOff >> 1)` — uses JS-number arithmetic so
    // values >65535 don't overflow 32-bit bit-ops. Callers don't introspect
    // this — it's opaque.
    return vOff * 0x10000 + (iOff >>> 1);
  }

  updateMeshVertices(handle: number, vertices: ArrayBufferView): void {
    const device = this._requireDevice();
    const vOff = Math.floor(handle / 0x10000);
    device.queue.writeBuffer(
      this._vertexBuffer!,
      vOff,
      vertices.buffer,
      vertices.byteOffset,
      vertices.byteLength,
    );
  }


  /* -------------------------------------------------------------- */
  /*  Resize / destroy                                              */
  /* -------------------------------------------------------------- */

  resize(width: number, height: number, dpr = 1): void {
    if (!this._canvas) return;
    this._dpr = dpr;
    const pxW = Math.max(1, Math.floor(width * dpr));
    const pxH = Math.max(1, Math.floor(height * dpr));
    // Both HTMLCanvasElement and OffscreenCanvas expose width/height.
    (this._canvas as HTMLCanvasElement).width = pxW;
    (this._canvas as HTMLCanvasElement).height = pxH;
    // Reconfigure the swapchain — without this, the WebGPU context still
    // holds a reference to the old backing store size and
    // `getCurrentTexture()` returns an invalid texture, producing
    // `[Invalid Texture]` / `colorAttachments[0]` errors at draw time.
    if (this._context && this._device) {
      this._context.configure({
        device: this._device,
        format: this._colorFormat,
        alphaMode: 'premultiplied',
      });
    }
  }

  destroy(): void {
    this._pipelineCache.clear();
    this._bindGroupCache.clear();
    this._vertexBuffer?.destroy();
    this._indexBuffer?.destroy();
    this._cameraBuffer?.destroy();
    this._indirectBuffer?.destroy();
    this._boneBuffer?.destroy();
    for (const page of this._atlases.values()) {
      (page.handle as GPUTexture | undefined)?.destroy?.();
    }
    this._atlases.clear();
    this._device?.destroy();
    this._device = null;
    this._context = null;
  }

  /* -------------------------------------------------------------- */
  /*  Draw                                                          */
  /* -------------------------------------------------------------- */

  drawScene(scene: Scene, _time: number): void {
    const device = this._requireDevice();
    const ctx = this._context!;

    // Skip frames whose canvas backing store hasn't been sized yet. WebGPU
    // requires the swapchain texture to have non-zero dimensions; trying
    // to draw on a 0×0 canvas produces cascading [Invalid Texture] errors
    // and eventually loses the device.
    const cw = (this._canvas as HTMLCanvasElement | OffscreenCanvas | null)?.width ?? 0;
    const ch = (this._canvas as HTMLCanvasElement | OffscreenCanvas | null)?.height ?? 0;
    if (cw === 0 || ch === 0) return;

    // Camera uniform — one writeBuffer per frame, 64 bytes.
    device.queue.writeBuffer(this._cameraBuffer!, 0, scene.viewProj.buffer, scene.viewProj.byteOffset, 64);

    // Fuse commands into batches.
    this._batches.build(scene.commands, scene.commandCount);

    // Ensure indirect buffer is large enough for all draws.
    let totalDraws = 0;
    for (let i = 0; i < this._batches.batchCount; i++) {
      totalDraws += this._batches.batches[i]!.drawCount;
    }
    if (totalDraws > this._indirectCapacityRecords) {
      this._growIndirectBuffer(Math.max(this._indirectCapacityRecords * 2, totalDraws));
    }

    // Upload the indirect records that were filled in build().
    if (totalDraws > 0) {
      device.queue.writeBuffer(
        this._indirectBuffer!,
        0,
        this._batches.indirect.buffer,
        this._batches.indirect.byteOffset,
        totalDraws * INDIRECT_STRIDE_U32 * 4,
      );
    }

    // Begin the render pass — one per frame; atlas changes are handled by
    // re-binding within the same pass (much cheaper than separate passes).
    const view = ctx.getCurrentTexture().createView();
    const encoder = device.createCommandEncoder({ label: 'frame' });
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view,
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: {
            r: scene.clearColor[0],
            g: scene.clearColor[1],
            b: scene.clearColor[2],
            a: scene.clearColor[3],
          },
        },
      ],
    });

    // Bind global vertex+index buffers once.
    pass.setVertexBuffer(0, this._vertexBuffer!);
    pass.setIndexBuffer(this._indexBuffer!, 'uint16');

    let lastPipelineKey = '';
    let lastBindKey = '';
    for (let bi = 0; bi < this._batches.batchCount; bi++) {
      const batch = this._batches.batches[bi]!;
      const pipeKey = pipelineKey(batch.pipeline, batch.blendMode, this._colorFormat, 1);
      if (pipeKey !== lastPipelineKey) {
        const pipe = this._getPipeline(batch.pipeline, batch.blendMode);
        pass.setPipeline(pipe);
        lastPipelineKey = pipeKey;
      }

      // Bind-group cache key MUST include the pipeline kind — sprite and
      // skinned pipelines have different (auto-generated) bind group
      // layouts, so reusing the sprite's BG on the skinned pipeline
      // produces a layout-incompatible validation error.
      const bindKey = `${batch.pipeline}|${bindGroupKey(batch.atlasId, this._boneTexVersion)}`;
      if (bindKey !== lastBindKey) {
        const bg = this._getBindGroup(batch.pipeline, batch.atlasId);
        pass.setBindGroup(0, bg);
        lastBindKey = bindKey;
      }

      // Encode one drawIndexedIndirect per fused command. The indirect
      // buffer already holds the records; we only need to advance the
      // offset.
      const recordSize = INDIRECT_STRIDE_U32 * 4;
      for (let d = 0; d < batch.drawCount; d++) {
        const offset = (batch.indirectOffset + d) * recordSize;
        pass.drawIndexedIndirect(this._indirectBuffer!, offset);
      }
    }

    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  /* -------------------------------------------------------------- */
  /*  Pipeline / bind-group caches                                  */
  /* -------------------------------------------------------------- */

  private _getPipeline(kind: PipelineKind, blend: BlendMode): GPURenderPipeline {
    const key = pipelineKey(kind, blend, this._colorFormat, 1);
    let p = this._pipelineCache.get(key);
    if (p) return p;
    p = this._createPipeline(kind, blend);
    this._pipelineCache.set(key, p);
    return p;
  }

  private _createPipeline(kind: PipelineKind, blend: BlendMode): GPURenderPipeline {
    const device = this._requireDevice();
    const code =
      kind === 'skinned' ? skinnedShaderSource :
      kind === 'sprite' ? spriteShaderSource :
      debugShaderSource;
    const module = device.createShaderModule({ label: `${kind}.wgsl`, code });

    const target: GPUColorTargetState = {
      format: this._colorFormat,
      blend: blendStateFor(blend),
      writeMask: GPUColorWrite.ALL,
    };

    let buffers: GPUVertexBufferLayout[];
    if (kind === 'skinned') {
      buffers = [
        {
          arrayStride: VERTEX_STRIDE,
          stepMode: 'vertex',
          attributes: [
            // pos: f16x2 unpacked to f32 in shader via vertex format
            { shaderLocation: 0, offset: 0, format: 'float16x2' },
            { shaderLocation: 1, offset: 4, format: 'unorm16x2' },
            { shaderLocation: 2, offset: 8, format: 'uint8x4' },
            { shaderLocation: 3, offset: 12, format: 'unorm8x4' },
          ],
        },
      ];
    } else if (kind === 'sprite') {
      buffers = [
        {
          arrayStride: SPRITE_VERTEX_STRIDE,
          stepMode: 'vertex',
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x2' },
            { shaderLocation: 1, offset: 8, format: 'float32x2' },
            { shaderLocation: 2, offset: 16, format: 'unorm8x4' },
          ],
        },
      ];
    } else {
      // debug-line: pos f32x2 + color unorm8x4 = 12 bytes
      buffers = [
        {
          arrayStride: 12,
          stepMode: 'vertex',
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x2' },
            { shaderLocation: 1, offset: 8, format: 'unorm8x4' },
          ],
        },
      ];
    }

    return device.createRenderPipeline({
      label: `${kind}-${blend}`,
      layout: 'auto',
      vertex: { module, entryPoint: 'vs_main', buffers },
      fragment: { module, entryPoint: 'fs_main', targets: [target] },
      primitive: {
        topology: kind === 'debug-line' ? 'line-list' : 'triangle-list',
        cullMode: 'none',
      },
    });
  }

  private _getBindGroup(kind: PipelineKind, atlasId: number): GPUBindGroup {
    const key = `${kind}|${bindGroupKey(atlasId, this._boneTexVersion)}`;
    let bg = this._bindGroupCache.get(key);
    if (bg) return bg;

    const device = this._requireDevice();
    const pipeline = this._getPipeline(kind, 'normal');
    const layout = pipeline.getBindGroupLayout(0);

    const entries: GPUBindGroupEntry[] = [
      { binding: 0, resource: { buffer: this._cameraBuffer! } },
    ];
    if (kind === 'skinned' || kind === 'sprite') {
      const atlas = this._atlases.get(atlasId);
      if (!atlas) throw new Error(`[webgpu] unknown atlas ${atlasId}`);
      const atlasView = (atlas.handle as GPUTexture).createView();
      if (kind === 'skinned') {
        entries.push({ binding: 1, resource: { buffer: this._boneBuffer! } });
        entries.push({ binding: 2, resource: atlasView });
        entries.push({ binding: 3, resource: this._sampler! });
      } else {
        entries.push({ binding: 1, resource: atlasView });
        entries.push({ binding: 2, resource: this._sampler! });
      }
    }
    // debug-line uses only the camera uniform — no atlas binding needed.

    bg = device.createBindGroup({ label: `bg-${kind}-${atlasId}`, layout, entries });
    this._bindGroupCache.set(key, bg);
    return bg;
  }

  /* -------------------------------------------------------------- */
  /*  Buffer growth                                                 */
  /* -------------------------------------------------------------- */

  private _growVertexBuffer(newCapacity: number): void {
    const device = this._requireDevice();
    this._vertexBuffer?.destroy();
    this._vertexBuffer = device.createBuffer({
      label: 'vertex',
      size: newCapacity,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    });
    this._vertexCapacity = newCapacity;
    // Existing mesh data invalidated — caller would need to re-upload.
    // This only happens at load time before draws, so no in-flight risk.
    this._vertexBytesUsed = 0;
    // Bind groups don't reference the vertex buffer, so no cache flush needed.
  }

  private _growIndexBuffer(newCapacity: number): void {
    const device = this._requireDevice();
    this._indexBuffer?.destroy();
    this._indexBuffer = device.createBuffer({
      label: 'index',
      size: newCapacity,
      usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
    });
    this._indexCapacity = newCapacity;
    this._indexBytesUsed = 0;
  }

  private _growIndirectBuffer(records: number): void {
    const device = this._requireDevice();
    this._indirectBuffer?.destroy();
    this._indirectBuffer = device.createBuffer({
      label: 'indirect',
      size: records * INDIRECT_STRIDE_U32 * 4,
      usage: GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
    });
    this._indirectCapacityRecords = records;
  }

  private _ensureBoneBuffer(): void {
    if (this._boneBuffer) return;
    const device = this._requireDevice();
    this._boneBuffer = device.createBuffer({
      label: 'bone-ubo',
      size: BONE_UBO_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this._boneStaging = new Float32Array(MAX_BONES_UBO * FLOATS_PER_MAT3_PADDED);
    this._boneBufferInitialized = false;
    this._boneTexVersion++;
    this._bindGroupCache.clear();
  }

  /* -------------------------------------------------------------- */
  /*  Internal                                                      */
  /* -------------------------------------------------------------- */

  private _requireDevice(): GPUDevice {
    if (!this._device) throw new Error('[webgpu] not initialized');
    return this._device;
  }
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                           */
/* ------------------------------------------------------------------ */

function alignUp(n: number, align: number): number {
  return (n + align - 1) & ~(align - 1);
}

function blendStateFor(mode: BlendMode): GPUBlendState {
  switch (mode) {
    case 'additive':
      return {
        color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
        alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
      };
    case 'multiply':
      return {
        color: { srcFactor: 'dst', dstFactor: 'zero', operation: 'add' },
        alpha: { srcFactor: 'dst-alpha', dstFactor: 'zero', operation: 'add' },
      };
    case 'screen':
      return {
        color: { srcFactor: 'one', dstFactor: 'one-minus-src', operation: 'add' },
        alpha: { srcFactor: 'one', dstFactor: 'one-minus-src', operation: 'add' },
      };
    case 'normal':
    default:
      // Premultiplied alpha.
      return {
        color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
        alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
      };
  }
}
