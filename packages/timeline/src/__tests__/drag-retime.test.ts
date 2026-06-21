/**
 * Drag-retime invariant: applying simulated retime moves preserves keyframe
 * ordering and frame-snap. This exercises the math used by the dope sheet's
 * pointer-move handler without instantiating React.
 */

import { describe, expect, it } from 'vitest';
import { snapToFrame, pxToTime } from '../viewport.js';
import { makeFixture } from './fixtures.js';

function simulateRetime(
  baselineTimes: number[],
  dxPx: number,
  zoom: number,
  fps: number,
): number[] {
  const dt = dxPx / zoom;
  return baselineTimes.map((t) => snapToFrame(t + dt, fps, 1));
}

describe('dope-sheet drag retime math', () => {
  const fixture = makeFixture();
  const anim = fixture.doc.animations[fixture.animationId]!;
  const track = anim.tracks[fixture.trackIds[0]!]!;
  const baseline = track.keyframeIds.map((id) => anim.keyframes[id]!.time);

  it('positive drag shifts all selected keyframes by same snapped delta', () => {
    const next = simulateRetime(baseline, 50, 100, 60);
    // dt = 0.5s → snaps to 30/60 = 0.5s exactly.
    expect(next[0]).toBeCloseTo(0.5, 6);
    expect(next[1]).toBeCloseTo(1.0, 6);
    expect(next[2]).toBeCloseTo(1.5, 6);
  });

  it('keyframe ordering is preserved', () => {
    const next = simulateRetime(baseline, 137, 100, 60);
    for (let i = 1; i < next.length; i++) {
      expect(next[i]).toBeGreaterThanOrEqual(next[i - 1]!);
    }
  });

  it('snap aligns to frame grid', () => {
    const next = simulateRetime(baseline, 1, 1000, 60);
    for (const t of next) {
      const frames = t * 60;
      expect(Math.abs(frames - Math.round(frames))).toBeLessThan(1e-9);
    }
  });

  it('pxToTime + back maps onto the viewport', () => {
    const vp = { zoom: 100, scroll: 0.1, width: 500 };
    expect(pxToTime(vp, 50)).toBeCloseTo(0.6, 9);
  });
});
