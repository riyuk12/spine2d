/**
 * Shader sources, inlined as strings.
 *
 * We embed the WGSL as TS string literals (not raw `.wgsl` file imports)
 * so the runtime bundle has zero loader dependency and tree-shakes per
 * pipeline. The strings stay in sync with the sibling `.wgsl` files —
 * those files exist for editor tooling (syntax highlight, linting).
 *
 * If you edit a `.wgsl` file, paste the contents back into the matching
 * `*Source` export below. There is a smoke test that asserts the strings
 * contain the expected entry-point names.
 */

export const skinnedShaderSource = /* wgsl */ `
struct Camera { viewProj : mat4x4<f32> };

// 64 bones × 3 columns each, stored as vec4 (last component unused). We use
// this layout instead of \`array<mat3x3<f32>, 64>\` because mat3x3 in a uniform
// array has historically been mis-strided by some WebGPU implementations.
// vec4 alignment is rock-solid everywhere.
struct Bones { c : array<vec4<f32>, 192> };

struct VertexIn {
  @location(0) position : vec2<f32>,
  @location(1) uv       : vec2<f32>,
  @location(2) boneIdx  : vec4<u32>,
  @location(3) weight   : vec4<f32>,
};

struct VertexOut {
  @builtin(position) clip_pos : vec4<f32>,
  @location(0) uv : vec2<f32>,
};

@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var<uniform> bones  : Bones;
@group(0) @binding(2) var atlas_tex : texture_2d<f32>;
@group(0) @binding(3) var atlas_samp : sampler;

fn applyBone(idx : u32, p : vec3<f32>) -> vec2<f32> {
  let base = idx * 3u;
  let c0 = bones.c[base + 0u];
  let c1 = bones.c[base + 1u];
  let c2 = bones.c[base + 2u];
  let rx = c0.x * p.x + c1.x * p.y + c2.x * p.z;
  let ry = c0.y * p.x + c1.y * p.y + c2.y * p.z;
  return vec2<f32>(rx, ry);
}

@vertex
fn vs_main(in : VertexIn) -> VertexOut {
  let p = vec3<f32>(in.position, 1.0);
  let p0 = applyBone(in.boneIdx.x, p);
  let p1 = applyBone(in.boneIdx.y, p);
  let p2 = applyBone(in.boneIdx.z, p);
  let p3 = applyBone(in.boneIdx.w, p);

  let world = p0 * in.weight.x
            + p1 * in.weight.y
            + p2 * in.weight.z
            + p3 * in.weight.w;

  var out : VertexOut;
  out.clip_pos = camera.viewProj * vec4<f32>(world, 0.0, 1.0);
  out.uv = in.uv;
  return out;
}

@fragment
fn fs_main(in : VertexOut) -> @location(0) vec4<f32> {
  let c = textureSample(atlas_tex, atlas_samp, in.uv);
  if (c.a < 0.001) { discard; }
  return c;
}
`;

export const spriteShaderSource = /* wgsl */ `
struct Camera { viewProj : mat4x4<f32> };

struct VertexIn {
  @location(0) position : vec2<f32>,
  @location(1) uv       : vec2<f32>,
  @location(2) color    : vec4<f32>,
};

struct VertexOut {
  @builtin(position) clip_pos : vec4<f32>,
  @location(0) uv    : vec2<f32>,
  @location(1) color : vec4<f32>,
};

@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var atlas_tex : texture_2d<f32>;
@group(0) @binding(2) var atlas_samp : sampler;

@vertex
fn vs_main(in : VertexIn) -> VertexOut {
  var out : VertexOut;
  out.clip_pos = camera.viewProj * vec4<f32>(in.position, 0.0, 1.0);
  out.uv = in.uv;
  out.color = in.color;
  return out;
}

@fragment
fn fs_main(in : VertexOut) -> @location(0) vec4<f32> {
  let c = textureSample(atlas_tex, atlas_samp, in.uv) * in.color;
  if (c.a < 0.001) { discard; }
  return c;
}
`;

export const debugShaderSource = /* wgsl */ `
struct Camera { viewProj : mat4x4<f32> };

struct VertexIn {
  @location(0) position : vec2<f32>,
  @location(1) color    : vec4<f32>,
};

struct VertexOut {
  @builtin(position) clip_pos : vec4<f32>,
  @location(0) color : vec4<f32>,
};

@group(0) @binding(0) var<uniform> camera : Camera;

@vertex
fn vs_main(in : VertexIn) -> VertexOut {
  var out : VertexOut;
  out.clip_pos = camera.viewProj * vec4<f32>(in.position, 0.0, 1.0);
  out.color = in.color;
  return out;
}

@fragment
fn fs_main(in : VertexOut) -> @location(0) vec4<f32> {
  return in.color;
}
`;
