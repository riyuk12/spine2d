/**
 * @s2d/math — zero-allocation math primitives for the spine2d editor and runtime.
 *
 * All vector / matrix types are plain Float32Array views (branded for type
 * safety). Every operation accepts an `out` first argument and writes into
 * it, returning the same reference. Use the typed-array `pool` to recycle
 * temporary buffers in hot loops.
 *
 * Re-export shape:
 *   import { vec2, vec3, vec4, mat3, mat4, quat, aabb, bezier, quantize, pool } from '@s2d/math';
 */

export * as vec2 from './vec2.js';
export * as vec3 from './vec3.js';
export * as vec4 from './vec4.js';
export * as mat3 from './mat3.js';
export * as mat4 from './mat4.js';
export * as quat from './quat.js';
export * as aabb from './aabb.js';
export * as bezier from './bezier.js';
export * as quantize from './quantize.js';
export * as pool from './pool.js';

export type {
  Vec2,
  Vec3,
  Vec4,
  Mat3,
  Mat4,
  Quat,
  ReadonlyVec2,
  ReadonlyVec3,
  ReadonlyVec4,
  ReadonlyMat3,
  ReadonlyMat4,
  ReadonlyQuat,
} from './types.js';
export { EPSILON } from './types.js';
export type { AABB } from './aabb.js';
