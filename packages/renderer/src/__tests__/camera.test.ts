/**
 * Camera2D smoke tests — projection matrix, pan, zoom-at-pivot.
 */

import { describe, expect, it } from 'vitest';
import { Camera2D } from '../camera.js';

describe('Camera2D', () => {
  it('produces an identity-ish ortho for a unit viewport at zoom 1', () => {
    const cam = new Camera2D();
    cam.setViewport(2, 2); // world extents [-1..1] at zoom 1
    const m = cam.update();
    // diagonal scales should be 1 (x), 1 (y), -1 (z)
    expect(m[0]).toBeCloseTo(1, 5);
    expect(m[5]).toBeCloseTo(1, 5);
    expect(m[10]).toBeCloseTo(-1, 5);
    expect(m[15]).toBeCloseTo(1, 5);
  });

  it('pan shifts the camera in world space inversely to pixel delta', () => {
    const cam = new Camera2D();
    cam.setViewport(100, 100);
    cam.pan(10, 0); // 10 px right → camera moves 10 world units left at zoom 1
    expect(cam.x).toBeCloseTo(-10);
  });

  it('zoomAt keeps the world point under the pivot stationary', () => {
    const cam = new Camera2D();
    cam.setViewport(200, 200);
    const pivot = [50, 80] as const;
    const before = cam.screenToWorld(pivot[0], pivot[1], new Float32Array(2));
    cam.zoomAt(pivot[0], pivot[1], 2);
    const after = cam.screenToWorld(pivot[0], pivot[1], new Float32Array(2));
    expect(after[0]).toBeCloseTo(before[0]!, 4);
    expect(after[1]).toBeCloseTo(before[1]!, 4);
    expect(cam.zoom).toBeCloseTo(2);
  });

  it('update() is a no-op when nothing changed', () => {
    const cam = new Camera2D();
    cam.setViewport(100, 100);
    const m1 = cam.update();
    const v1 = m1[0];
    // mutate the returned buffer to detect re-write
    m1[0] = 999;
    const m2 = cam.update();
    expect(m2[0]).toBe(999);
    // After markDirty the matrix is rebuilt
    cam.markDirty();
    const m3 = cam.update();
    expect(m3[0]).toBeCloseTo(v1!);
  });
});
