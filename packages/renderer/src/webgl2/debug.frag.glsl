#version 300 es
// Debug-line fragment shader — passthrough color.
// Equivalent to fs_main in src/shaders/debug.wgsl.

precision highp float;

in vec4 v_color;
out vec4 outColor;

void main() {
  outColor = v_color;
}
