import { describe, expect, it } from 'vitest';
import {
  chooseTickSpacing,
  clampZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  pxToTime,
  snapToFrame,
  timeToPx,
  visibleDuration,
  visibleRange,
} from '../viewport.js';

describe('viewport math', () => {
  const vp = { zoom: 100, scroll: 1, width: 1000 };

  it('timeToPx and pxToTime are exact inverses', () => {
    for (const t of [0, 0.123, 1, 1.999, 7.5]) {
      const x = timeToPx(vp, t);
      expect(pxToTime(vp, x)).toBeCloseTo(t, 9);
    }
  });

  it('zoom=100 means 1 second is 100 pixels', () => {
    expect(timeToPx(vp, vp.scroll + 1) - timeToPx(vp, vp.scroll)).toBe(100);
  });

  it('snapToFrame rounds to nearest frame', () => {
    expect(snapToFrame(0.51, 60, 1)).toBeCloseTo(31 / 60, 6);
    expect(snapToFrame(0.5, 60, 1)).toBeCloseTo(30 / 60, 6);
    expect(snapToFrame(0.5, 60, 5)).toBeCloseTo(30 / 60, 6);
    // off (fps=0)
    expect(snapToFrame(0.5, 0, 1)).toBe(0.5);
  });

  it('clampZoom respects bounds', () => {
    expect(clampZoom(0)).toBe(MIN_ZOOM);
    expect(clampZoom(MIN_ZOOM)).toBe(MIN_ZOOM);
    expect(clampZoom(1e9)).toBe(MAX_ZOOM);
    expect(clampZoom(100)).toBe(100);
  });

  it('visibleDuration / visibleRange reflect width/zoom/scroll', () => {
    expect(visibleDuration(vp)).toBe(10);
    expect(visibleRange(vp)).toEqual([1, 11]);
  });

  it('chooseTickSpacing keeps labels ≥ minPx apart', () => {
    const spacing = chooseTickSpacing(100, 60);
    expect(spacing * 100).toBeGreaterThanOrEqual(60);
  });
});
