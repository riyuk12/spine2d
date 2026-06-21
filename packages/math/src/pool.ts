/**
 * Tiny per-size free-list pools for typed arrays. Use these to avoid
 * GC churn in hot paths (e.g. mesh deform, batch building).
 *
 * Pools are intentionally simple: one bucket per exact size. They are
 * not thread-safe; create separate pools per worker.
 */

interface Pool<T> {
  buckets: Map<number, T[]>;
  capacity: number;
}

function makePool<T>(capacityPerBucket: number): Pool<T> {
  return { buckets: new Map(), capacity: capacityPerBucket };
}

function acquire<T>(pool: Pool<T>, size: number, make: () => T, zero: (v: T) => void): T {
  const bucket = pool.buckets.get(size);
  if (bucket && bucket.length > 0) {
    const v = bucket.pop() as T;
    zero(v);
    return v;
  }
  return make();
}

function releaseInto<T>(pool: Pool<T>, size: number, v: T): void {
  let bucket = pool.buckets.get(size);
  if (!bucket) {
    bucket = [];
    pool.buckets.set(size, bucket);
  }
  if (bucket.length < pool.capacity) {
    bucket.push(v);
  }
}

// Module-level pools. Bucket cap is conservative — tweak per workload.
const DEFAULT_CAPACITY = 32;

const f32Pool = makePool<Float32Array>(DEFAULT_CAPACITY);
const f64Pool = makePool<Float64Array>(DEFAULT_CAPACITY);
const i16Pool = makePool<Int16Array>(DEFAULT_CAPACITY);
const u16Pool = makePool<Uint16Array>(DEFAULT_CAPACITY);
const u8Pool = makePool<Uint8Array>(DEFAULT_CAPACITY);
const i8Pool = makePool<Int8Array>(DEFAULT_CAPACITY);

function zeroArr(v: { fill: (x: number) => void }): void {
  v.fill(0);
}

export function acquireF32(size: number): Float32Array {
  return acquire(f32Pool, size, () => new Float32Array(size), zeroArr);
}
export function releaseF32(arr: Float32Array): void {
  releaseInto(f32Pool, arr.length, arr);
}

export function acquireF64(size: number): Float64Array {
  return acquire(f64Pool, size, () => new Float64Array(size), zeroArr);
}
export function releaseF64(arr: Float64Array): void {
  releaseInto(f64Pool, arr.length, arr);
}

export function acquireI16(size: number): Int16Array {
  return acquire(i16Pool, size, () => new Int16Array(size), zeroArr);
}
export function releaseI16(arr: Int16Array): void {
  releaseInto(i16Pool, arr.length, arr);
}

export function acquireU16(size: number): Uint16Array {
  return acquire(u16Pool, size, () => new Uint16Array(size), zeroArr);
}
export function releaseU16(arr: Uint16Array): void {
  releaseInto(u16Pool, arr.length, arr);
}

export function acquireU8(size: number): Uint8Array {
  return acquire(u8Pool, size, () => new Uint8Array(size), zeroArr);
}
export function releaseU8(arr: Uint8Array): void {
  releaseInto(u8Pool, arr.length, arr);
}

export function acquireI8(size: number): Int8Array {
  return acquire(i8Pool, size, () => new Int8Array(size), zeroArr);
}
export function releaseI8(arr: Int8Array): void {
  releaseInto(i8Pool, arr.length, arr);
}

/**
 * Polymorphic release — dispatches by the array's constructor. Useful when
 * a caller stored a generic typed array and lost the specific type.
 */
export function release(arr: ArrayBufferView): void {
  if (arr instanceof Float32Array) releaseF32(arr);
  else if (arr instanceof Float64Array) releaseF64(arr);
  else if (arr instanceof Int16Array) releaseI16(arr);
  else if (arr instanceof Uint16Array) releaseU16(arr);
  else if (arr instanceof Uint8Array) releaseU8(arr);
  else if (arr instanceof Int8Array) releaseI8(arr);
  // Other typed arrays silently ignored — caller manages them.
}

/** Drop all pooled arrays. Mostly useful for tests. */
export function clearAll(): void {
  f32Pool.buckets.clear();
  f64Pool.buckets.clear();
  i16Pool.buckets.clear();
  u16Pool.buckets.clear();
  u8Pool.buckets.clear();
  i8Pool.buckets.clear();
}

/** Snapshot of pooled array counts per size. For debugging / tests. */
export function stats(): {
  f32: Record<number, number>;
  f64: Record<number, number>;
  i16: Record<number, number>;
  u16: Record<number, number>;
  u8: Record<number, number>;
  i8: Record<number, number>;
} {
  const toObj = <T>(p: Pool<T>): Record<number, number> => {
    const o: Record<number, number> = {};
    for (const [k, v] of p.buckets) o[k] = v.length;
    return o;
  };
  return {
    f32: toObj(f32Pool),
    f64: toObj(f64Pool),
    i16: toObj(i16Pool),
    u16: toObj(u16Pool),
    u8: toObj(u8Pool),
    i8: toObj(i8Pool),
  };
}
