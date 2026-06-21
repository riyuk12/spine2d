// Debug overlay pipeline — colored line lists and points.
// Used in the editor / dev HUD to draw bones, mesh wireframes, gizmos.

struct Camera {
  viewProj : mat4x4<f32>,
};

struct VertexIn {
  @location(0) position : vec2<f32>,
  @location(1) color    : vec4<f32>,   // u8x4 unorm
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
