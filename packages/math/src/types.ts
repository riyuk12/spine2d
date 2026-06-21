/**
 * Branded typed-array aliases. Runtime representation is plain Float32Array
 * so values upload directly to the GPU without conversion.
 *
 * The brand exists only at the type level — it disappears under
 * `verbatimModuleSyntax` since we always use `type` imports.
 */

declare const __vec2Brand: unique symbol;
declare const __vec3Brand: unique symbol;
declare const __vec4Brand: unique symbol;
declare const __mat3Brand: unique symbol;
declare const __mat4Brand: unique symbol;
declare const __quatBrand: unique symbol;

export type Vec2 = Float32Array & { readonly [__vec2Brand]: true };
export type Vec3 = Float32Array & { readonly [__vec3Brand]: true };
export type Vec4 = Float32Array & { readonly [__vec4Brand]: true };
export type Mat3 = Float32Array & { readonly [__mat3Brand]: true };
export type Mat4 = Float32Array & { readonly [__mat4Brand]: true };
export type Quat = Float32Array & { readonly [__quatBrand]: true };

/** Read-only numeric tuple input form, accepted anywhere a vector is required. */
export type ReadonlyVec2 = ArrayLike<number>;
export type ReadonlyVec3 = ArrayLike<number>;
export type ReadonlyVec4 = ArrayLike<number>;
export type ReadonlyMat3 = ArrayLike<number>;
export type ReadonlyMat4 = ArrayLike<number>;
export type ReadonlyQuat = ArrayLike<number>;

export const EPSILON = 1e-6;
