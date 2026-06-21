#version 300 es
// Sprite fragment shader — atlas sample × per-vertex tint with alpha-discard.
// Equivalent to fs_main in src/shaders/sprite.wgsl.

precision highp float;
precision highp sampler2D;

in vec2 v_uv;
in vec4 v_color;

uniform sampler2D u_atlas;

out vec4 outColor;

void main() {
  vec4 c = texture(u_atlas, v_uv) * v_color;
  if (c.a < 0.001) discard;
  outColor = c;
}
