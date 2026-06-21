import { describe, expect, it, vi } from 'vitest';
import { RendererPool } from '../instance-cache.js';

describe('RendererPool', () => {
  it('caches by adapter + key and refcounts', () => {
    const pool = new RendererPool<{ id: number }>();
    const factory = vi.fn(() => ({ id: 7 }));
    const a = pool.acquire('gpu-1', 'atlas-A', factory);
    const b = pool.acquire('gpu-1', 'atlas-A', factory);
    expect(a).toBe(b);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('different adapter keys do not share', () => {
    const pool = new RendererPool<{ id: number }>();
    const a = pool.acquire('gpu-1', 'X', () => ({ id: 1 }));
    const b = pool.acquire('gpu-2', 'X', () => ({ id: 2 }));
    expect(a).not.toBe(b);
  });

  it('release decrements and disposes at zero', () => {
    const pool = new RendererPool<{ id: number }>();
    const dispose = vi.fn();
    pool.acquire('a', 'k', () => ({ id: 1 }));
    pool.acquire('a', 'k', () => ({ id: 1 }));
    pool.release('a', 'k', dispose);
    expect(pool.peek('a', 'k')).toBeDefined();
    expect(dispose).not.toHaveBeenCalled();
    pool.release('a', 'k', dispose);
    expect(pool.peek('a', 'k')).toBeUndefined();
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
