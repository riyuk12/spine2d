import { describe, expect, it, vi } from 'vitest';
import { Coalescer } from '../coalesce.js';

describe('Coalescer', () => {
  it('coalesces multiple pushes for the same key into a single flush', () => {
    const flush = vi.fn();
    // Manually-driven scheduler — we never invoke the rAF callback so the
    // only flush happens when we call flushNow() ourselves.
    const c = new Coalescer<number>(flush, {
      schedule: () => 0,
      cancel: () => undefined,
    });
    c.push('k', 1);
    c.push('k', 2);
    c.push('k', 3);
    c.flushNow();
    expect(flush).toHaveBeenCalledTimes(1);
    expect(flush).toHaveBeenCalledWith('k', 3);
  });

  it('flushes once per gesture end', () => {
    const flush = vi.fn();
    let pending: (() => void) | null = null;
    const c = new Coalescer<number>(flush, {
      schedule: (cb) => {
        pending = cb;
        return 1;
      },
      cancel: () => {
        pending = null;
      },
    });
    c.begin();
    c.push('a', 1);
    c.push('a', 2);
    c.push('b', 5);
    c.end();
    expect(flush).toHaveBeenCalledTimes(2);
    expect(pending).toBe(null);
  });

  it('discard drops pending updates', () => {
    const flush = vi.fn();
    const c = new Coalescer<number>(flush, {
      schedule: () => 7,
      cancel: () => undefined,
    });
    c.push('x', 1);
    c.discard();
    c.flushNow();
    expect(flush).not.toHaveBeenCalled();
  });

  it('inGesture tracks begin/end nesting', () => {
    const c = new Coalescer<number>(
      () => undefined,
      { schedule: () => 0, cancel: () => undefined },
    );
    expect(c.inGesture()).toBe(false);
    c.begin();
    c.begin();
    expect(c.inGesture()).toBe(true);
    c.end();
    expect(c.inGesture()).toBe(true);
    c.end();
    expect(c.inGesture()).toBe(false);
  });
});
