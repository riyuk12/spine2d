// Cross-instance cache so multiple Players sharing a GPU adapter can share
// the heavy bits: compiled pipelines, atlas textures, and mesh uploads.
//
// The cache is *keyed by an adapter token string* which is typically the
// renderer's reported `adapterId`. If the renderer can't report one (e.g.
// WebGL2 with masked extensions), we fall back to the backend kind so
// at least all WebGL2 contexts share one pool. This is not perfect — the
// renderer owns the actual GPU resource so cross-context sharing only
// works when the resource is itself shareable (atlas ImageBitmap, mesh
// CPU buffers). The cache is purely advisory.

export interface CacheEntry<T> {
  value: T;
  refs: number;
}

export class RendererPool<T> {
  private _pools = new Map<string, Map<string, CacheEntry<T>>>();

  /**
   * Acquire a cached value. If absent, `factory()` produces one. The entry
   * refcount is incremented; remember to `release(key)` when done.
   */
  acquire(adapterKey: string, key: string, factory: () => T): T {
    let pool = this._pools.get(adapterKey);
    if (!pool) {
      pool = new Map();
      this._pools.set(adapterKey, pool);
    }
    const existing = pool.get(key);
    if (existing) {
      existing.refs++;
      return existing.value;
    }
    const value = factory();
    pool.set(key, { value, refs: 1 });
    return value;
  }

  release(adapterKey: string, key: string, dispose?: (value: T) => void): void {
    const pool = this._pools.get(adapterKey);
    if (!pool) return;
    const entry = pool.get(key);
    if (!entry) return;
    entry.refs--;
    if (entry.refs <= 0) {
      pool.delete(key);
      dispose?.(entry.value);
      if (pool.size === 0) this._pools.delete(adapterKey);
    }
  }

  /** Test helper — returns cached value if present, without bumping refs. */
  peek(adapterKey: string, key: string): T | undefined {
    return this._pools.get(adapterKey)?.get(key)?.value;
  }

  /** For test reset only. Disposes every entry. */
  clear(dispose?: (value: T) => void): void {
    if (dispose) {
      for (const pool of this._pools.values()) {
        for (const entry of pool.values()) dispose(entry.value);
      }
    }
    this._pools.clear();
  }
}

// Module-level shared pools. `unknown` value type — typed views are
// established by callers (atlas vs pipeline). Kept as anonymous singletons
// to avoid per-Player allocation.
export const atlasPool = new RendererPool<unknown>();
export const pipelinePool = new RendererPool<unknown>();
