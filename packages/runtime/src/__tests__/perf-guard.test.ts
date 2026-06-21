import { describe, expect, it } from 'vitest';
import { PerfGuard } from '../perf-guard.js';

describe('PerfGuard', () => {
  it('does not skip when EMA is under budget', () => {
    const g = new PerfGuard(16);
    for (let i = 0; i < 30; i++) g.record(10);
    expect(g.shouldSkip('offscreen-anim')).toBe(false);
    expect(g.shouldSkip('blend-tree')).toBe(false);
    expect(g.shouldSkip('events')).toBe(false);
  });

  it('skips offscreen animation first when over budget', () => {
    const g = new PerfGuard(16);
    for (let i = 0; i < 30; i++) g.record(25);
    expect(g.shouldSkip('offscreen-anim')).toBe(true);
  });

  it('skips events only when way over budget', () => {
    const g = new PerfGuard(16);
    // Mildly over (≈18ms EMA): events still run.
    for (let i = 0; i < 30; i++) g.record(18);
    expect(g.shouldSkip('events')).toBe(false);
    // Way over (≈40ms EMA): events skipped.
    for (let i = 0; i < 60; i++) g.record(40);
    expect(g.shouldSkip('events')).toBe(true);
  });

  it('reset clears EMA back to budget', () => {
    const g = new PerfGuard(16);
    for (let i = 0; i < 60; i++) g.record(50);
    g.reset();
    expect(g.shouldSkip('offscreen-anim')).toBe(false);
    expect(g.averageMs).toBeCloseTo(16);
  });

  it('records sample count up to ring size', () => {
    const g = new PerfGuard();
    for (let i = 0; i < 200; i++) g.record(10);
    expect(g.sampleCount).toBe(60);
  });
});
