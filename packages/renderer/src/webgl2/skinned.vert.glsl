#version 300 es
// Skinned mesh vertex shader — Linear Blend Skinning.
// Equivalent to src/shaders/skinned.wgsl, translated to GLSL ES 3.00.
//
// Bone matrices live in a 2D float texture (RGBA32F if available, else
// RGBA16F). Two texels per matrix:
//   texel0 = (a, b, c, d)      — 2×2 rotation/scale (column-major)
//   texel1 = (tx, ty, _, _)    — translation, padding
//
// Vertex stream layout (16 bytes/vertex, matches WebGPU):
//   loc 0 : pos      f16 × 2  → HALF_FLOAT
//   loc 1 : uv       u16 × 2  → UNSIGNED_SHORT normalized
//   loc 2 : boneIdx  u8  × 4  → UNSIGNED_BYTE (integer attribute via vertexAttribIPointer)
//   loc 3 : weight   u8  × 4  → UNSIGNED_BYTE normalized

precision highp float;
precision highp int;
precision highp sampler2D;

layout(location = 0) in vec2 a_position;
layout(location = 1) in vec2 a_uv;
layout(location = 2) in uvec4 a_boneIdx;
layout(location = 3) in vec4 a_weight;

uniform mat4 u_viewProj;
uniform sampler2D u_boneTex;

out vec2 v_uv;

const int BONE_TEX_WIDTH = 256;
const int TEXELS_PER_MATRIX = 2;

// Fetch one affine matrix as (a,b,c,d, tx,ty) from the bone texture.
// Returns a mat3x2 represented as three vec2 columns (col0=(a,b), col1=(c,d), col2=(tx,ty)).
void sampleBone(in uint idx, out vec2 m0, out vec2 m1, out vec2 m2) {
  int base = int(idx) * TEXELS_PER_MATRIX;
  int col0 = base % BONE_TEX_WIDTH;
  int row0 = base / BONE_TEX_WIDTH;
  vec4 t0 = texelFetch(u_boneTex, ivec2(col0,     row0), 0);
  vec4 t1 = texelFetch(u_boneTex, ivec2(col0 + 1, row0), 0);
  m0 = vec2(t0.x, t0.y);
  m1 = vec2(t0.z, t0.w);
  m2 = vec2(t1.x, t1.y);
}

vec2 applyAffine(vec2 m0, vec2 m1, vec2 m2, vec2 p) {
  return m0 * p.x + m1 * p.y + m2;
}

void main() {
  vec2 a0, b0, c0;
  vec2 a1, b1, c1;
  vec2 a2, b2, c2;
  vec2 a3, b3, c3;
  sampleBone(a_boneIdx.x, a0, b0, c0);
  sampleBone(a_boneIdx.y, a1, b1, c1);
  sampleBone(a_boneIdx.z, a2, b2, c2);
  sampleBone(a_boneIdx.w, a3, b3, c3);

  vec2 p0 = applyAffine(a0, b0, c0, a_position);
  vec2 p1 = applyAffine(a1, b1, c1, a_position);
  vec2 p2 = applyAffine(a2, b2, c2, a_position);
  vec2 p3 = applyAffine(a3, b3, c3, a_position);

  vec2 world = p0 * a_weight.x
             + p1 * a_weight.y
             + p2 * a_weight.z
             + p3 * a_weight.w;

  gl_Position = u_viewProj * vec4(world, 0.0, 1.0);
  v_uv = a_uv;
}
