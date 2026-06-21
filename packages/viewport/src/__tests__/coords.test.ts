import { describe, expect, it } from 'vitest';
import {
  pixelDeltaToWorld,
  roundtripScreen,
  screenToWorld,
  worldToScreen,
  type CameraLike,
} from '../coords.js';

function makeCamera(over: Partial<CameraLike> = {}): CameraLike {
  return {
    x: 0,
    y: 0,
    zoom: 1,
    viewportWidth: 800,
    viewportHeight: 600,
    ...over,
  };
}

describe('coords', () => {
  it('screen center maps to camera origin', () => {
    const cam = makeCamera();
    const w = screenToWorld(cam, 400, 300);
    expect(w[0]).toBeCloseTo(0, 6);
    expect(w[1]).toBeCloseTo(0, 6);
  });

  it('screen->world->screen roundtrip is identity at zoom=1', () => {
    const cam = makeCamera();
    for (const [px, py] of [[0, 0], [50, 80], [400, 300], [799, 599]] as const) {
      const out = roundtripScreen(cam, px, py);
      expect(out[0]).toBeCloseTo(px, 4);
      expect(out[1]).toBeCloseTo(py, 4);
    }
  });

  it('roundtrip survives non-identity camera (pan + zoom)', () => {
    const cam = makeCamera({ x: 23.5, y: -17.25, zoom: 2.5 });
    for (const [px, py] of [[10, 20], [123, 456], [400, 300]] as const) {
      const out = roundtripScreen(cam, px, py);
      expect(out[0]).toBeCloseTo(px, 3);
      expect(out[1]).toBeCloseTo(py, 3);
    }
  });

  it('pixel delta to world flips Y and scales by zoom', () => {
    const cam = makeCamera({ zoom: 4 });
    const d = pixelDeltaToWorld(cam, 8, 4);
    expect(d[0]).toBeCloseTo(2, 6);
    expect(d[1]).toBeCloseTo(-1, 6);
  });

  it('worldToScreen agrees with the inverse of screenToWorld', () => {
    const cam = makeCamera({ x: 5, y: 9, zoom: 1.75 });
    const px = 250;
    const py = 100;
    const w = screenToWorld(cam, px, py);
    const s = worldToScreen(cam, w[0], w[1]);
    expect(s[0]).toBeCloseTo(px, 4);
    expect(s[1]).toBeCloseTo(py, 4);
  });
});
