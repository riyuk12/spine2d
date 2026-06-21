import { describe, expect, it } from 'vitest';

import { packBin, type PackInput } from '../packer/maxrects.js';

function input(id: string, w: number, h: number): PackInput {
  return { id, w, h };
}

describe('packBin (MaxRects / BSSF)', () => {
  it('packs four equal quadrants into a square bin with no leftovers', () => {
    const items = [
      input('a', 50, 50),
      input('b', 50, 50),
      input('c', 50, 50),
      input('d', 50, 50),
    ];
    const r = packBin(items, 100, 100);
    expect(r.unplaced).toHaveLength(0);
    expect(r.rects).toHaveLength(4);

    // No overlaps + all inside the bin.
    for (let i = 0; i < r.rects.length; i++) {
      const a = r.rects[i]!;
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.y).toBeGreaterThanOrEqual(0);
      expect(a.x + a.w).toBeLessThanOrEqual(100);
      expect(a.y + a.h).toBeLessThanOrEqual(100);
      for (let j = i + 1; j < r.rects.length; j++) {
        const b = r.rects[j]!;
        const overlap =
          a.x < b.x + b.w &&
          a.x + a.w > b.x &&
          a.y < b.y + b.h &&
          a.y + a.h > b.y;
        expect(overlap).toBe(false);
      }
    }
  });

  it('reports items too large for the bin as unplaced', () => {
    const items = [input('big', 200, 200), input('small', 10, 10)];
    const r = packBin(items, 100, 100);
    expect(r.unplaced.map((i) => i.id)).toEqual(['big']);
    expect(r.rects.map((i) => i.id)).toEqual(['small']);
  });

  it('places a single rect at the origin', () => {
    const r = packBin([input('only', 30, 40)], 100, 100);
    expect(r.rects).toHaveLength(1);
    expect(r.rects[0]).toMatchObject({ id: 'only', x: 0, y: 0, w: 30, h: 40 });
  });

  it('returns the empty layout for an empty input list', () => {
    const r = packBin([], 64, 64);
    expect(r.rects).toHaveLength(0);
    expect(r.unplaced).toHaveLength(0);
    expect(r.width).toBe(64);
    expect(r.height).toBe(64);
  });

  it('skips degenerate (zero-area) inputs', () => {
    const r = packBin([input('zero', 0, 10), input('ok', 5, 5)], 32, 32);
    expect(r.rects.map((i) => i.id)).toEqual(['ok']);
    expect(r.unplaced).toHaveLength(0);
  });

  it('packs many small rects deterministically without overlap', () => {
    const items: PackInput[] = [];
    for (let i = 0; i < 20; i++) {
      items.push(input(`r${i}`, 16, 16));
    }
    const r = packBin(items, 128, 128); // 64 slots > 20 needed
    expect(r.unplaced).toHaveLength(0);
    expect(r.rects).toHaveLength(20);

    for (let i = 0; i < r.rects.length; i++) {
      const a = r.rects[i]!;
      for (let j = i + 1; j < r.rects.length; j++) {
        const b = r.rects[j]!;
        const overlap =
          a.x < b.x + b.w &&
          a.x + a.w > b.x &&
          a.y < b.y + b.h &&
          a.y + a.h > b.y;
        expect(overlap).toBe(false);
      }
    }
  });

  it('marks rotated = false on every placed rect (rotation disabled)', () => {
    const r = packBin([input('a', 30, 10), input('b', 10, 30)], 64, 64);
    expect(r.unplaced).toHaveLength(0);
    for (const rect of r.rects) {
      expect(rect.rotated).toBe(false);
    }
  });
});
