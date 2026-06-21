// Unskinned sprite pipeline — textured quads with a per-vertex tint.
// Used for static background elements and sprite-only slots that don't
// need bone weights (cheaper vertex shader, no bone texture binding).

struct Camera {
  viewProj : mat4x4<f32>,
};

struct VertexIn {
  @location(0) position : vec2<f32>,
  @location(1) uv       : vec2<f32>,
  @location(2) color    : vec4<f32>,   // u8x4 unorm, premultiplied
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
  if (c.a < 0.001) {
    discard;
  }
  return c;
}
