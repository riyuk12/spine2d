import { describe, expect, it } from 'vitest';
import { pointInMarquee, segmentInMarquee } from '../gizmos/MarqueeBox.js';

describe('marquee', () => {
  it('pointInMarquee — inside / outside / on-edge', () => {
    expect(pointInMarquee(5, 5, 0, 0, 10, 10)).toBe(true);
    expect(pointInMarquee(0, 0, 0, 0, 10, 10)).toBe(true);
    expect(pointInMarquee(10, 10, 0, 0, 10, 10)).toBe(true);
    expect(pointInMarquee(-1, 5, 0, 0, 10, 10)).toBe(false);
    expect(pointInMarquee(5, 11, 0, 0, 10, 10)).toBe(false);
  });

  it('pointInMarquee accepts reversed coords', () => {
    expect(pointInMarquee(5, 5, 10, 10, 0, 0)).toBe(true);
  });

  it('segmentInMarquee — fully inside', () => {
    expect(segmentInMarquee(1, 1, 9, 9, 0, 0, 10, 10)).toBe(true);
  });

  it('segmentInMarquee — fully outside', () => {
    expect(segmentInMarquee(-10, -10, -5, -5, 0, 0, 10, 10)).toBe(false);
  });

  it('segmentInMarquee — crossing the box', () => {
    expect(segmentInMarquee(-5, 5, 15, 5, 0, 0, 10, 10)).toBe(true);
  });

  it('segmentInMarquee — endpoint inside, other end far away', () => {
    expect(segmentInMarquee(5, 5, 100, 100, 0, 0, 10, 10)).toBe(true);
  });

  it('segmentInMarquee — parallel and outside', () => {
    expect(segmentInMarquee(0, 20, 10, 20, 0, 0, 10, 10)).toBe(false);
  });
});
