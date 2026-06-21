import { describe, expect, it, vi } from 'vitest';
import {
  drawDiamond,
  pickKeyframe,
  pickKeyframesInRect,
  renderDopeSheet,
  DIAMOND_HALF,
  type KeyframeTheme,
  type RenderRow,
} from '../keyframe-render.js';
import type { TrackDoc, KeyframeDoc } from '@s2d/document';

const theme: KeyframeTheme = {
  fill: '#fff',
  stroke: '#000',
  selectedFill: '#f80',
  selectedStroke: '#000',
  interpColor: { stepped: '#ff0', linear: '#00f', bezier: '#0f0' },
  rowBgEven: '#111',
  rowBgOdd: '#222',
  rowLine: '#333',
};

function makeRow(trackId: string, kfs: Array<[string, number]>): RenderRow {
  const track: TrackDoc = {
    id: trackId,
    target: { kind: 'bone', boneId: 'b1', property: 'rotate' },
    keyframeIds: kfs.map(([id]) => id),
  };
  const keyframes: KeyframeDoc[] = kfs.map(([id, t]) => ({
    id,
    time: t,
    value: 0,
    interpolation: 'linear',
  }));
  return { y: 0, height: 22, track, keyframes };
}

describe('keyframe-render — picking', () => {
  const viewport = { zoom: 100, scroll: 0, width: 1000 };
  const row = makeRow('t1', [
    ['k1', 0],
    ['k2', 0.5],
    ['k3', 1.0],
  ]);

  it('pickKeyframe hits the diamond at the right pixel', () => {
    const cy = row.y + row.height / 2;
    const hit = pickKeyframe(viewport, [row], 50, cy);
    expect(hit?.keyframe.id).toBe('k2');
    const miss = pickKeyframe(viewport, [row], 50 + DIAMOND_HALF + 2, cy);
    expect(miss).toBeNull();
  });

  it('pickKeyframesInRect returns all keyframes whose center is inside', () => {
    const hits = pickKeyframesInRect(viewport, [row], -5, 0, 60, 22);
    expect(hits.map((h) => h.keyframeId).sort()).toEqual(['k1', 'k2']);
  });

  it('pickKeyframesInRect rejects when y is outside the row', () => {
    const hits = pickKeyframesInRect(viewport, [row], 0, 100, 200, 200);
    expect(hits).toEqual([]);
  });
});

describe('renderDopeSheet', () => {
  it('clears and draws without throwing', () => {
    const ctx = createMockContext();
    renderDopeSheet({
      ctx,
      width: 200,
      height: 22,
      viewport: { zoom: 100, scroll: 0, width: 200 },
      rows: [makeRow('t1', [['k1', 0.1]])],
      isSelected: () => false,
      theme,
    });
    expect(ctx.clearRect).toHaveBeenCalled();
    expect(ctx.fill).toHaveBeenCalled();
  });
});

describe('drawDiamond', () => {
  it('emits a 4-segment closed path', () => {
    const ctx = createMockContext();
    drawDiamond(ctx, 10, 10, 5);
    expect(ctx.beginPath).toHaveBeenCalled();
    expect(ctx.closePath).toHaveBeenCalled();
  });
});

function createMockContext(): CanvasRenderingContext2D {
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    setTransform: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    fillText: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textBaseline: 'middle',
  } as unknown as CanvasRenderingContext2D;
}
