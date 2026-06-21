/**
 * Atlas loader — uploads source bitmaps to a backend texture.
 *
 * The asset pipeline (module 5) emits KTX2/Basis files containing
 * pre-compressed mip chains. At runtime we decode either:
 *   - an `ImageBitmap` (raw RGBA, browser-decoded) → `copyExternalImageToTexture`
 *   - a `Uint8Array` containing a KTX2 file → decoded mip chain → `writeTexture`
 *
 * The KTX2 path is a TODO — it requires the Basis transcoder which
 * we'll ship separately to keep the core runtime under budget. See
 * comments in `loadKTX2` for the integration plan.
 */

import type { AtlasPage, AtlasUploadOpts } from './types.js';

/* ------------------------------------------------------------------ */
/*  WebGPU atlas creation                                             */
/* ------------------------------------------------------------------ */

export function createAtlasFromBitmapGPU(
  device: GPUDevice,
  bitmap: ImageBitmap,
  id: number,
  opts: AtlasUploadOpts = {},
): AtlasPage {
  const mipmaps = opts.mipmaps !== false;
  const mipLevelCount = mipmaps ? mipLevelsFor(bitmap.width, bitmap.height) : 1;

  const tex = device.createTexture({
    label: opts.label ?? `atlas#${id}`,
    size: { width: bitmap.width, height: bitmap.height, depthOrArrayLayers: 1 },
    format: 'rgba8unorm',
    mipLevelCount,
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST |
      GPUTextureUsage.RENDER_ATTACHMENT, // RENDER_ATTACHMENT needed for mip generation
  });

  // Upload pixel data. We prefer copyExternalImageToTexture (fast, browser-
  // decoded path), but it fails on certain images on certain platforms
  // (notably alpha-channel PNGs on macOS Metal). Fall back to extracting
  // ImageData via OffscreenCanvas + writeTexture in that case.
  let uploaded = false;
  try {
    device.queue.copyExternalImageToTexture(
      { source: bitmap, flipY: false },
      { texture: tex, mipLevel: 0, premultipliedAlpha: true },
      { width: bitmap.width, height: bitmap.height },
    );
    uploaded = true;
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[atlas] copyExternalImageToTexture failed, falling back to writeTexture:', err);
  }

  if (!uploaded) {
    uploadViaImageData(device, tex, bitmap);
  }

  if (mipmaps && mipLevelCount > 1) {
    generateMipmapsGPU(device, tex, bitmap.width, bitmap.height, mipLevelCount);
  }

  logAtlasUpload(bitmap);

  return {
    id,
    width: bitmap.width,
    height: bitmap.height,
    handle: tex,
  };
}

/**
 * Structured log of an atlas upload, including a sampled first pixel value.
 * Mirrors mmp's `[mmp:atlas]` line so the two pipelines can be diffed.
 * Sampling is best-effort; failures are swallowed silently.
 */
function logAtlasUpload(bitmap: ImageBitmap): void {
  // Avoid log spam in production. We probe a global toggle if present.
  const dbg = (globalThis as unknown as { __s2d_DEBUG?: { enabled?: boolean } }).__s2d_DEBUG;
  if (dbg && dbg.enabled === false) return;
  try {
    const w = bitmap.width;
    const h = bitmap.height;
    let r = 0, g = 0, b = 0, a = 0;
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(1, 1);
      const cx = c.getContext('2d');
      if (cx) {
        (cx as OffscreenCanvasRenderingContext2D).drawImage(bitmap, 0, 0, 1, 1);
        const px = (cx as OffscreenCanvasRenderingContext2D).getImageData(0, 0, 1, 1).data;
        r = px[0] ?? 0;
        g = px[1] ?? 0;
        b = px[2] ?? 0;
        a = px[3] ?? 0;
      }
    }
    // eslint-disable-next-line no-console
    console.info(`[s2d:atlas] uploaded w=${w} h=${h} firstPixel=[${r},${g},${b},${a}]`);
  } catch {
    /* sampling is best-effort */
  }
}

/**
 * Fallback uploader: bitmap → OffscreenCanvas → ImageData → writeTexture.
 *
 * Slower than `copyExternalImageToTexture` but works for every WebGPU
 * implementation since it operates on raw bytes. Used when the fast path
 * throws — typical on alpha-channel PNGs in some Metal/SwiftShader configs.
 */
function uploadViaImageData(
  device: GPUDevice,
  tex: GPUTexture,
  bitmap: ImageBitmap,
): void {
  const w = bitmap.width;
  const h = bitmap.height;
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(w, h)
      : (() => {
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          return c;
        })();
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('[atlas] could not get 2d context for fallback upload');
  (ctx as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D).drawImage(
    bitmap,
    0,
    0,
  );
  const imageData = (ctx as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D)
    .getImageData(0, 0, w, h);

  device.queue.writeTexture(
    { texture: tex, mipLevel: 0 },
    imageData.data,
    { offset: 0, bytesPerRow: w * 4, rowsPerImage: h },
    { width: w, height: h, depthOrArrayLayers: 1 },
  );
}

/**
 * KTX2 / Basis Universal path.
 *
 * TODO: integrate `@webgpu/basis-transcoder` (or similar) as an optional
 * peer dep. The flow:
 *   1. Parse KTX2 container → get supercompressed payload + spec.
 *   2. Transcode to a GPU-native format the device supports:
 *      - desktop: BC7
 *      - Android: ASTC-4x4
 *      - iOS: ASTC-4x4
 *      - fallback: ETC2 or uncompressed RGBA8
 *   3. Create texture with that format, `writeTexture` each mip.
 *
 * Until then this throws so callers fail loudly during dev rather than
 * silently rendering blanks.
 */
export function createAtlasFromKTX2GPU(
  _device: GPUDevice,
  _data: Uint8Array,
  _id: number,
  _opts: AtlasUploadOpts = {},
): AtlasPage {
  throw new Error(
    '[atlas] KTX2/Basis path not implemented yet. Decode to ImageBitmap and call createAtlasFromBitmapGPU instead.',
  );
}

/* ------------------------------------------------------------------ */
/*  Mipmap generation (WebGPU)                                        */
/* ------------------------------------------------------------------ */

/**
 * Hardware-accelerated 2× downsample chain using a fullscreen blit
 * pipeline. Built lazily and cached on the device for reuse across atlases.
 */
function generateMipmapsGPU(
  device: GPUDevice,
  texture: GPUTexture,
  width: number,
  height: number,
  mipLevelCount: number,
): void {
  const pipeline = getMipmapPipeline(device);
  const sampler = getMipmapSampler(device);

  const encoder = device.createCommandEncoder({ label: 'mipgen' });

  for (let i = 1; i < mipLevelCount; i++) {
    const srcView = texture.createView({
      baseMipLevel: i - 1,
      mipLevelCount: 1,
    });
    const dstView = texture.createView({
      baseMipLevel: i,
      mipLevelCount: 1,
    });

    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: sampler },
        { binding: 1, resource: srcView },
      ],
    });

    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: dstView,
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0, g: 0, b: 0, a: 0 },
        },
      ],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.draw(3); // fullscreen triangle
    pass.end();
  }

  device.queue.submit([encoder.finish()]);
  // Note: width/height args unused here but kept for future per-level overrides.
  void width;
  void height;
}

const _mipPipelineCache = new WeakMap<GPUDevice, GPURenderPipeline>();
const _mipSamplerCache = new WeakMap<GPUDevice, GPUSampler>();

function getMipmapPipeline(device: GPUDevice): GPURenderPipeline {
  let p = _mipPipelineCache.get(device);
  if (p) return p;

  const shader = device.createShaderModule({
    label: 'mipgen.wgsl',
    code: /* wgsl */ `
      @group(0) @binding(0) var s : sampler;
      @group(0) @binding(1) var src : texture_2d<f32>;

      struct VOut {
        @builtin(position) pos : vec4<f32>,
        @location(0) uv : vec2<f32>,
      };

      // Big covering triangle: vertex IDs 0,1,2 -> NDC (-1,-1),(3,-1),(-1,3)
      @vertex
      fn vs(@builtin(vertex_index) vid : u32) -> VOut {
        var out : VOut;
        let x = f32((vid << 1u) & 2u) * 2.0 - 1.0;
        let y = f32(vid & 2u) * 2.0 - 1.0;
        out.pos = vec4<f32>(x, -y, 0.0, 1.0);
        out.uv = vec2<f32>((x + 1.0) * 0.5, (y + 1.0) * 0.5);
        return out;
      }

      @fragment
      fn fs(in : VOut) -> @location(0) vec4<f32> {
        return textureSample(src, s, in.uv);
      }
    `,
  });

  p = device.createRenderPipeline({
    label: 'mipgen',
    layout: 'auto',
    vertex: { module: shader, entryPoint: 'vs' },
    fragment: {
      module: shader,
      entryPoint: 'fs',
      targets: [{ format: 'rgba8unorm' }],
    },
    primitive: { topology: 'triangle-list' },
  });

  _mipPipelineCache.set(device, p);
  return p;
}

function getMipmapSampler(device: GPUDevice): GPUSampler {
  let s = _mipSamplerCache.get(device);
  if (s) return s;
  s = device.createSampler({
    label: 'mipgen-sampler',
    magFilter: 'linear',
    minFilter: 'linear',
  });
  _mipSamplerCache.set(device, s);
  return s;
}

/* ------------------------------------------------------------------ */
/*  Shared helpers                                                    */
/* ------------------------------------------------------------------ */

export function mipLevelsFor(width: number, height: number): number {
  return 1 + Math.floor(Math.log2(Math.max(width, height)));
}
