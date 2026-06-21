import { describe, expect, it } from 'vitest';

import { findAlphaBounds } from '../trim.js';

/**
 * Build a synthetic RGBA buffer (Uint8ClampedArray, matching ImageData.data)
 * with a single opaque rectangle.
 */
function makeBuffer(
  w: number,
  h: number,
  rect: { x: number; y: number; w: number; h: number; alpha?: number },
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  const alpha = rect.alpha ?? 255;
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const i = (y * w + x) * 4;
      buf[i] = 255;
      buf[i + 1] = 128;
      buf[i + 2] = 64;
      buf[i + 3] = alpha;
    }
  }
  return buf;
}

describe('findAlphaBounds', () => {
  it('finds a centered opaque rect inside a transparent canvas', () => {
    const buf = makeBuffer(16, 16, { x: 4, y: 5, w: 6, h: 7 });
    const rect = findAlphaBounds(buf, 16, 16);
    expect(rect).toEqual({ x: 4, y: 5, w: 6, h: 7 });
  });

  it('returns a zero-rect for a fully transparent buffer', () => {
    const buf = new Uint8ClampedArray(8 * 8 * 4);
    const rect = findAlphaBounds(buf, 8, 8);
    expect(rect).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  it('returns full bounds when every pixel is opaque', () => {
    const buf = makeBuffer(5, 4, { x: 0, y: 0, w: 5, h: 4 });
    const rect = findAlphaBounds(buf, 5, 4);
    expect(rect).toEqual({ x: 0, y: 0, w: 5, h: 4 });
  });

  it('honors threshold (alpha <= threshold is treated as transparent)', () => {
    const buf = makeBuffer(8, 8, { x: 2, y: 2, w: 3, h: 3, alpha: 10 });
    // With threshold 0, the alpha=10 rect counts.
    expect(findAlphaBounds(buf, 8, 8, 0)).toEqual({ x: 2, y: 2, w: 3, h: 3 });
    // With threshold 32, it should be invisible.
    expect(findAlphaBounds(buf, 8, 8, 32)).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  it('tightly bounds a single opaque pixel', () => {
    const buf = makeBuffer(10, 10, { x: 7, y: 3, w: 1, h: 1 });
    expect(findAlphaBounds(buf, 10, 10)).toEqual({ x: 7, y: 3, w: 1, h: 1 });
  });
});
