import { describe, expect, it, vi } from 'vitest';
import { FrameScheduler } from '../scheduler.js';

describe('FrameScheduler', () => {
  it('invokes the callback with deltaMs after start()', () => {
    let pending: ((t: number) => void) | null = null;
    let now = 0;
    const cb = vi.fn();
    const sch = new FrameScheduler(cb, {
      request: (fn) => {
        pending = fn;
        return 1;
      },
      cancel: () => {},
      now: () => now,
    });
    sch.start();
    expect(pending).not.toBeNull();
    now = 16;
    pending!(16);
    expect(cb).toHaveBeenCalledWith(16, 16);
  });

  it('stop() halts the loop', () => {
    let pending: ((t: number) => void) | null = null;
    const cb = vi.fn();
    const sch = new FrameScheduler(cb, {
      request: (fn) => {
        pending = fn;
        return 1;
      },
      cancel: () => {
        pending = null;
      },
      now: () => 0,
    });
    sch.start();
    sch.stop();
    expect(sch.running).toBe(false);
  });

  it('manual tick() bypasses rAF', () => {
    let now = 0;
    const cb = vi.fn();
    const sch = new FrameScheduler(cb, { now: () => now });
    sch.start();
    now = 32;
    sch.tick(32);
    expect(cb).toHaveBeenLastCalledWith(32, 32);
  });

  it('caps deltaMs after long pauses (no spiral of death)', () => {
    let now = 0;
    const cb = vi.fn();
    const sch = new FrameScheduler(cb, { now: () => now });
    sch.start();
    now = 10_000;
    sch.tick();
    const [dt] = cb.mock.calls[cb.mock.calls.length - 1]!;
    expect(dt).toBeLessThanOrEqual(250);
  });
});
