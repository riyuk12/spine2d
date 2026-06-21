/**
 * JSON serialization with first-class support for BigInt and TypedArrays.
 *
 * The document model itself is plain JSON, but commands/payloads may include
 * exotic numeric types in the future, and assets may carry binary blobs.
 * We wrap them in sentinel objects so round-trips are lossless.
 */

import type { Document } from './types.js';

const SENTINEL = '__s2d_type__';

type TypedArrayCtor =
  | Int8ArrayConstructor
  | Uint8ArrayConstructor
  | Uint8ClampedArrayConstructor
  | Int16ArrayConstructor
  | Uint16ArrayConstructor
  | Int32ArrayConstructor
  | Uint32ArrayConstructor
  | Float32ArrayConstructor
  | Float64ArrayConstructor;

const TYPED_ARRAY_CTORS: Record<string, TypedArrayCtor> = {
  Int8Array,
  Uint8Array,
  Uint8ClampedArray,
  Int16Array,
  Uint16Array,
  Int32Array,
  Uint32Array,
  Float32Array,
  Float64Array,
};

function isTypedArray(v: unknown): v is ArrayBufferView {
  return ArrayBuffer.isView(v) && !(v instanceof DataView);
}

function replacer(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') {
    return { [SENTINEL]: 'BigInt', value: value.toString() };
  }
  if (isTypedArray(value)) {
    const ctorName = value.constructor.name;
    // Cast to a typed-array view of `number` so .from / Array.from is safe.
    const arrLike = value as unknown as ArrayLike<number>;
    return {
      [SENTINEL]: 'TypedArray',
      ctor: ctorName,
      data: Array.from(arrLike),
    };
  }
  if (value instanceof ArrayBuffer) {
    return {
      [SENTINEL]: 'ArrayBuffer',
      data: Array.from(new Uint8Array(value)),
    };
  }
  return value;
}

function reviver(_key: string, value: unknown): unknown {
  if (value && typeof value === 'object' && SENTINEL in (value as object)) {
    const tag = (value as Record<string, unknown>)[SENTINEL];
    const v = value as Record<string, unknown>;
    if (tag === 'BigInt' && typeof v.value === 'string') {
      return BigInt(v.value);
    }
    if (tag === 'TypedArray' && typeof v.ctor === 'string' && Array.isArray(v.data)) {
      const Ctor = TYPED_ARRAY_CTORS[v.ctor];
      if (Ctor) return new Ctor(v.data as number[]);
    }
    if (tag === 'ArrayBuffer' && Array.isArray(v.data)) {
      return new Uint8Array(v.data as number[]).buffer;
    }
  }
  return value;
}

export function documentToJSON(doc: Document, pretty = false): string {
  return JSON.stringify(doc, replacer, pretty ? 2 : undefined);
}

export function documentFromJSON(s: string): Document {
  const parsed = JSON.parse(s, reviver) as Document;
  return parsed;
}

/**
 * Generic value (un)wrapper — exposed for callers that store other shapes
 * (e.g. command payloads written into IndexedDB) and need the same handling.
 */
export function encodeValue(v: unknown): string {
  return JSON.stringify(v, replacer);
}

export function decodeValue<T = unknown>(s: string): T {
  return JSON.parse(s, reviver) as T;
}
