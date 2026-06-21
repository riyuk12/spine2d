#version 300 es
// Sprite vertex shader — equivalent to vs_main in src/shaders/sprite.wgsl.
//
// Sprite stream layout (20 bytes/vertex):
//   loc 0 : pos    f32 × 2
//   loc 1 : uv     f32 × 2
//   loc 2 : color  u8  × 4  normalized (premultiplied)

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
