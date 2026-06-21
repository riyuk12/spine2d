/**
 * Quantize stage — redundant keyframe drop preserves the curve within
 * the tolerance.
 */

import { describe, it, expect } from 'vitest';
import { createDocument, newId, type AnimationDoc, type TrackDoc, type KeyframeDoc } from '@s2d/document';
import { quantizeAnimations } from '../bake/quantize-animations.js';

describe('quantizeAnimations', () => {
  it('drops collinear interior keyframes within tolerance', () => {
    const doc = createDocument({ name: 'q' });
    const animId = newId();
    const trackId = newId();
    // Linear ramp 0 → 1 over 10 keyframes — interior keys are redundant.
    const keyframes: Record<string, KeyframeDoc> = {};
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) {
      const id = newId();
      ids.push(id);
      keyframes[id] = {
        id,
        time: i * 0.1,
        value: i / 9,
        interpolation: 'linear',
      };
    }
    const tracks: Record<string, TrackDoc> = {
      [trackId]: {
        id: trackId,
        target: { kind: 'bone', boneId: 'b', property: 'rotate' },
        keyframeIds: ids,
      },
    };
    const anim: AnimationDoc = {
      id: animId,
      name: 'a',
      duration: 1,
      tracks,
      keyframes,
    };
    doc.animations[animId] = anim;

    const result = quantizeAnimations(doc, { tolerance: 0.05 });
    const newAnim = result.animations[animId]!;
    const newTrack = newAnim.tracks[trackId]!;
    // First+last must always survive; interior should mostly be dropped.
    expect(newTrack.keyframeIds.length).toBeLessThanOrEqual(4);
    expect(newTrack.keyframeIds.length).toBeGreaterThanOrEqual(2);

    // Reconstructed values at endpoints must match.
    const firstKey = newAnim.keyframes[newTrack.keyframeIds[0]!]!;
    const lastKey = newAnim.keyframes[newTrack.keyframeIds[newTrack.keyframeIds.length - 1]!]!;
    expect(asNum(firstKey.value)).toBeCloseTo(0, 1);
    expect(asNum(lastKey.value)).toBeCloseTo(1, 1);
  });

  it('preserves tracks with fewer than 3 keyframes', () => {
    const doc = createDocument({ name: 'q' });
    const animId = newId();
    const trackId = newId();
    const kid1 = newId();
    const kid2 = newId();
    doc.animations[animId] = {
      id: animId,
      name: 'a',
      duration: 1,
      tracks: {
        [trackId]: {
          id: trackId,
          target: { kind: 'bone', boneId: 'b', property: 'rotate' },
          keyframeIds: [kid1, kid2],
        },
      },
      keyframes: {
        [kid1]: { id: kid1, time: 0, value: 0, interpolation: 'linear' },
        [kid2]: { id: kid2, time: 1, value: 1, interpolation: 'linear' },
      },
    };

    const result = quantizeAnimations(doc, { tolerance: 0.05 });
    expect(result.animations[animId]!.tracks[trackId]!.keyframeIds.length).toBe(2);
  });
});

function asNum(v: KeyframeDoc['value']): number {
  if (typeof v === 'number') return v;
  if (Array.isArray(v) && typeof v[0] === 'number') return v[0];
  return Number.NaN;
}
