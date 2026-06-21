#version 300 es
// Skinned mesh fragment shader — atlas sample with early alpha-discard.
// Equivalent to fs_main in src/shaders/skinned.wgsl.

precision highp float;
precision highp sampler2D;

in vec2 v_uv;
uniform sampler2D u_atlas;

out vec4 outColor;

void main() {
  vec4 c = texture(u_atlas, v_uv);
  if (c.a < 0.001) discard;
  outColor = c;
}
