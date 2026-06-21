#version 300 es
// Debug-line vertex shader — equivalent to vs_main in src/shaders/debug.wgsl.
//
// Debug stream layout (12 bytes/vertex):
//   loc 0 : pos    f32 × 2
//   loc 1 : color  u8  × 4  normalized

precision highp float;

layout(location = 0) in vec2 a_position;
layout(location = 1) in vec4 a_color;

uniform mat4 u_viewProj;

out vec4 v_color;

void main() {
  gl_Position = u_viewProj * vec4(a_position, 0.0, 1.0);
  v_color = a_color;
}
