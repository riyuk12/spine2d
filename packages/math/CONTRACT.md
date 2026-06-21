# `@s2d/math` — Public Contract

Zero-allocation math primitives for the spine2d motion-graphics editor and runtime.
Consumed by every other package (renderer, format, skeleton, animation, ...).

## Import shape

```ts
import { vec2, vec3, vec4, mat3, mat4, quat, aabb, bezier, quantize, pool } from '@s2d/math';
import type { Vec2, Mat3, Mat4, Quat, AABB } from '@s2d/math';
```

No deep imports across packages. Always import the top-level namespace.

## Runtime representation

All vector / matrix primitives are plain `Float32Array` instances:

| Type | Length | Layout |
|---|---|---|
| `Vec2` | 2 | `(x, y)` |
| `Vec3` | 3 | `(x, y, z)` |
| `Vec4` | 4 | `(x, y, z, w)` |
| `Mat3` | 9 | column-major; 2D affine has third row `(0,0,1)` |
| `Mat4` | 16 | column-major (WGSL `mat4x4<f32>` compatible) |
| `Quat` | 4 | `(x, y, z, w)`, identity is `(0,0,0,1)` |

Types are branded at the TypeScript level only — at runtime they are
indistinguishable from `Float32Array`, so they upload directly to a
GPU buffer or texture without any conversion step.

`AABB` is a plain `{ min: Vec2; max: Vec2 }` record. Callers own the
underlying Vec2 storage; the AABB does not allocate on operations
beyond `aabb.create()`.

## Out-param convention (the core invariant)

Every operation that produces a vector / matrix takes the destination
buffer as its **first argument** and returns that same reference for
chaining:

```ts
vec2.add(out, a, b);            // writes a + b into out, returns out
mat3.multiply(out, parent, local);
quat.slerp(out, q0, q1, t);
```

Aliasing the output with an input is permitted everywhere unless the
function documents otherwise — implementations read all inputs into
locals before writing the output.

The only allocators are:

- `vec2.create / vec3.create / vec4.create / mat3.create / mat4.create / quat.create`
- `aabb.create`
- `pool.acquire*` (recycle, not allocate, after the first call)

These must NOT appear inside a render loop or animation tick. Use
the pool or pre-allocated scratch buffers instead.

## Zero-allocation rule

No function in `@s2d/math` ever allocates inside its body, with the
sole exception of `quantize.quantizeNormalized` which uses two small
local `Array`s during its largest-remainder distribution. Do not call
`quantizeNormalized` per-frame — it is a build/export-time helper.

## Module summary

| Module | Surface |
|---|---|
| `vec2` | `create, set, copy, add, sub, mul, scale, dot, cross, length, lengthSquared, normalize, lerp, distance, distanceSquared, equals, exactEquals, negate, zero` |
| `vec3` | `create, set, copy, add, sub, mul, scale, dot, cross, length, lengthSquared, normalize, lerp, distance, equals, negate, zero` |
| `vec4` | `create, set, copy, add, sub, mul, scale, dot, length, lengthSquared, normalize, lerp, distance, equals, negate, zero` |
| `mat3` | `create, identity, copy, fromTRS, multiply, invert, determinant, transformVec2, transformDir2, translate, rotate, scale` |
| `mat4` | `create, identity, copy, multiply, invert, orthographic, fromMat3` |
| `quat` | `create, identity, set, copy, fromAxisAngle, multiply, dot, length, normalize, conjugate, invert, slerp, nlerp, equals` |
| `aabb` | `create, reset, set, copy, expand, expandAABB, contains, containsAABB, intersects, fromPoints, width, height, isEmpty, center` |
| `bezier` | `evalCubic, evalCubic1D, evalEase, tangentCubic` |
| `quantize` | `floatToInt16, int16ToFloat, floatToInt8, int8ToFloat, floatToUint8, uint8ToFloat, quantizeNormalized` |
| `pool` | `acquire{F32,F64,I16,U16,U8,I8}, release{F32,F64,I16,U16,U8,I8}, release, clearAll, stats` |

## Numerical contracts

- `vec*.normalize` of the zero vector returns the zero vector (no NaN).
- `quat.normalize` / `quat.invert` of the zero quaternion returns the zero quaternion.
- `mat3.invert` and `mat4.invert` of a singular matrix leave `out` unchanged.
- `quat.slerp` always takes the shortest path (flips `b` when `dot(a,b) < 0`).
- `bezier.evalEase` clamps `t` to `[0, 1]`; output is clamped at the endpoints.
- `quantize` functions clamp inputs to the supplied range before converting.

## Coordinate / orientation conventions

- 2D world space uses Y-up (matches typical art tooling and Spine).
- `mat3.fromTRS(tx, ty, angle, sx, sy)` produces `T * R * S` with
  positive `angle` measured counter-clockwise (radians).
- `mat4.orthographic` outputs clip space with z in `[0, 1]` (WebGPU
  convention). For a WebGL2 fallback, the renderer remaps as needed.

## Testing

Vitest, ≥95% line coverage on each module. Tests live in
`src/__tests__/*.test.ts` and run via `pnpm test`.
