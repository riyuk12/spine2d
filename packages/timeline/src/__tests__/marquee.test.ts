/**
 * Marquee select picks the right keyframes given a rect in canvas space.
 */

import { describe, expect, it } from 'vitest';
import { pickKeyframesInRect, ROW_HEIGHT, type RenderRow } from '../keyframe-render.js';
import type { TrackDoc, KeyframeDoc } from '@s2d/document';

function row(y: number, trackId: string, keyframes: Array<[string, number]>): RenderRow {
  const track: TrackDoc = {
    id: trackId,
    target: { kind: 'bone', boneId: 'b', property: 'rotate' },
    keyframeIds: keyframes.map(([id]) => id),
  };
  const kfs: KeyframeDoc[] = keyframes.map(([id, t]) => ({
    id,
    time: t,
    value: 0,
    interpolation: 'linear',
  }));
  return { y, height: ROW_HEIGHT, track, keyframes: kfs };
}

describe('marquee select', () => {
  const viewport = { zoom: 100, scroll: 0, width: 1000 };
  const rows: RenderRow[] = [
    row(0, 't1', [
      ['a', 0.1],
      ['b', 0.5],
      ['c', 0.9],
    ]),
    row(ROW_HEIGHT, 't2', [
      ['x', 0.2],
      ['y', 0.7],
    ]),
  ];

  it('selects keyframes within the rectangle, on the right row', () => {
    const hits = pickKeyframesInRect(viewport, rows, 0, 0, 60, ROW_HEIGHT);
    // x=0..60 covers times 0..0.6 → a, b on row 0, none on row 1 (y outside).
    expect(hits.map((h) => h.keyframeId).sort()).toEqual(['a', 'b']);
  });

  it('selects across rows', () => {
    // Rect width 60px at zoom=100 covers time [0, 0.6] — so we expect
    // a (0.1) and b (0.5) on row 0 but not c (0.9); on row 1 we expect
    // x (0.2) but not y (0.7). The full rect height covers both rows.
    // Original test passed width=100 which actually covers every keyframe
    // including c and y; the expected list `['a','b','x']` betrays the
    // intent — width was a transcription error from the sibling test.
    const hits = pickKeyframesInRect(viewport, rows, 0, 0, 60, ROW_HEIGHT * 2);
    expect(hits.map((h) => h.keyframeId).sort()).toEqual(['a', 'b', 'x']);
  });

  it('handles inverted rectangle coordinates', () => {
    const hits = pickKeyframesInRect(viewport, rows, 60, ROW_HEIGHT, 0, 0);
    expect(hits.map((h) => h.keyframeId).sort()).toEqual(['a', 'b']);
  });

  it('returns empty when rect misses all keyframes', () => {
    const hits = pickKeyframesInRect(viewport, rows, 200, 200, 250, 250);
    expect(hits).toEqual([]);
  });
});
