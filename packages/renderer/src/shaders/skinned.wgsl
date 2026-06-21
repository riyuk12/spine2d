// Skinned mesh pipeline — LBS in the vertex shader.
//
// Bone matrices are passed via a uniform buffer (formerly a texture; the
// texture path had too many places for a packing bug to hide). The buffer
// is a `mat3x3<f32>[MAX_BONES]` array. Each entry encodes a 2D affine:
//
//   col0 = (a,  b,  0)
//   col1 = (c,  d,  0)
//   col2 = (tx, ty, 1)
//
// In std140/uniform layout, mat3x3 takes 3 × 16-byte columns (vec3 padded
// to vec4). The CPU-side packing in WebGPUBackend.setBoneMatrices writes
// 12 floats per matrix: [a, b, 0, _pad, c, d, 0, _pad, tx, ty, 1, _pad].

const MAX_BONES : u32 = 64u;

struct Camera {
  viewProj : mat4x4<f32>,
};

struct Bones {
  m : array<mat3x3<f32>, MAX_BONES>,
};

@group(0) @binding(0) var<uniform> camera : Camera;
@group(0) @binding(1) var<uniform> bones  : Bones;
@group(0) @binding(2) var atlas_tex : texture_2d<f32>;
@group(0) @binding(3) var atlas_samp : sampler;

struct VertexIn {
  @location(0) position : vec2<f32>,     // f16x2 unpacked
  @location(1) uv       : vec2<f32>,     // u16x2 unorm unpacked
  @location(2) boneIdx  : vec4<u32>,     // u8x4
  @location(3) weight   : vec4<f32>,     // u8x4 unorm
};

struct VertexOut {
  @builtin(position) clip_pos : vec4<f32>,
  @location(0) uv : vec2<f32>,
};

fn applyBone(idx : u32, p : vec3<f32>) -> vec2<f32> {
  let m = bones.m[idx];
  let r = m * p;
  return r.xy;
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
  if (c.a < 0.001) {
    discard;
  }
  return c;
}
