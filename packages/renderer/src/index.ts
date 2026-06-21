/**
 * @s2d/renderer — public barrel.
 *
 * The runtime budget is <30KB gz. We only re-export what consumers
 * actually need; deep imports from `webgpu/`, `webgl2/`, `shaders/`
 * are not part of the public API.
 */

export { Renderer, type RendererOptions } from './renderer.js';
export { Camera2D } from './camera.js';
export { BatchBuilder, INDIRECT_STRIDE_U32 } from './batch-builder.js';
export { DevHUD, type FrameStats } from './dev-hud.js';

export {
  // Layout constants
  VERTEX_STRIDE,
  VERTEX_OFFSET,
  SPRITE_VERTEX_STRIDE,
  BONE_TEX_WIDTH,
  TEXELS_PER_MATRIX,
  MATRICES_PER_ROW,
  FLOATS_PER_MATRIX_PADDED,
  // Types
  type AtlasPage,
  type AtlasUploadOpts,
  type BatchInfo,
  type BlendMode,
  type DrawCommand,
  type IBackend,
  type IRenderer,
  type PipelineDescriptor,
  type PipelineKind,
  type Scene,
} from './types.js';

// Shader sources are re-exported so the runtime package can include them
// in a pre-warmed pipeline cache during cold-start without a second fetch.
export {
  skinnedShaderSource,
  spriteShaderSource,
  debugShaderSource,
} from './shaders/index.js';
