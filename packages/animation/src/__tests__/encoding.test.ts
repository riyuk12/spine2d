import { describe, expect, it } from 'vitest';
import {
  compressTrack,
  decompressTrack,
  dropRedundantKeyframes,
} from '../keyframe-encoding.js';
import { Interp, TrackType, type Track } from '../types.js';
import { key, track } from './fixtures.js';

describe('keyframe encoding', () => {
  it('roundtrips translate keyframes within quantization tolerance', () => {
    const t: Track = track(TrackType.BoneTranslate, 0, [
      key(0, [0, 0]),
      key(500, [50, -25]),
      key(1000, [100, 50]),
    ]);
    const compressed = compressTrack(t, { min: -200, max: 200 });
    const keys = decompressTrack(compressed);
    for (let i = 0; i < t.keyframes.length; i++) {
      expect(keys[i]?.time).toBe(t.keyframes[i]?.time);
      for (let c = 0; c < 2; c++) {
        expect(keys[i]?.value[c]).toBeCloseTo(t.keyframes[i]?.value[c] ?? 0, 1);
      }
    }
  });

  it('preserves bezier tangents through roundtrip', () => {
    const t: Track = track(TrackType.BoneRotate, 0, [
      {
        time: 0,
        value: new Float32Array([0]),
        interp: Interp.Bezier,
        tangentOut: [0.42, 0],
        tangentIn: [0.58, 1],
      },
      key(1000, [1]),
    ]);
    const c = compressTrack(t, { min: -Math.PI, max: Math.PI });
    const keys = decompressTrack(c);
    const first = keys[0];
    expect(first?.interp).toBe(Interp.Bezier);
    expect(first?.tangentOut?.[0]).toBeCloseTo(0.42, 1);
    expect(first?.tangentOut?.[1]).toBeCloseTo(0, 1);
    expect(first?.tangentIn?.[0]).toBeCloseTo(0.58, 1);
    expect(first?.tangentIn?.[1]).toBeCloseTo(1, 1);
  });

  it('dropRedundantKeyframes drops linearly-predictable middle keys', () => {
    // Three colinear keys: middle is dropable.
    const t: Track = track(TrackType.BoneTranslate, 0, [
      key(0, [0, 0]),
      key(500, [50, 50]),
      key(1000, [100, 100]),
    ]);
    const dropped = dropRedundantKeyframes(t, 0.001);
    expect(dropped).toBe(1);
    expect(t.keyframes.length).toBe(2);
  });

  it('dropRedundantKeyframes preserves curve within tolerance', () => {
    // Keys on a sine curve sampled densely — drop with a loose eps and
    // verify reconstructed values stay within that eps.
    const samples: Array<[number, number]> = [];
    for (let i = 0; i <= 20; i++) {
      const t = i * 50;
      samples.push([t, Math.sin((t / 1000) * Math.PI)]);
    }
    const tr: Track = track(
      TrackType.BoneRotate,
      0,
      samples.map(([t, v]) => key(t, [v])),
    );
    const original = samples.map(s => s[1]);
    dropRedundantKeyframes(tr, 0.05);
    // Reconstruct at original times using linear lerp over kept keys.
    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i];
      if (sample === undefined) continue;
      const t = sample[0];
      const expected = original[i] ?? 0;
      // find bracketing kept keys
      let lo = tr.keyframes[0];
      let hi = tr.keyframes[tr.keyframes.length - 1];
      for (let k = 0; k < tr.keyframes.length - 1; k++) {
        const a = tr.keyframes[k];
        const b = tr.keyframes[k + 1];
        if (a !== undefined && b !== undefined && a.time <= t && b.time >= t) {
          lo = a;
          hi = b;
          break;
        }
      }
      if (lo === undefined || hi === undefined) continue;
      const span = hi.time - lo.time;
      const u = span > 0 ? (t - lo.time) / span : 0;
      const va = lo.value[0] ?? 0;
      const vb = hi.value[0] ?? 0;
      const recon = va + (vb - va) * u;
      expect(Math.abs(recon - expected)).toBeLessThanOrEqual(0.05 + 1e-6);
    }
  });

  it('preserves bezier-eased keyframes when dropping linear ones', () => {
    const t: Track = track(TrackType.BoneTranslate, 0, [
      key(0, [0, 0], Interp.Linear),
      {
        time: 500,
        value: new Float32Array([50, 50]),
        interp: Interp.Bezier,
        tangentOut: [0.42, 0],
        tangentIn: [0.58, 1],
      },
      key(1000, [100, 100], Interp.Linear),
    ]);
    dropRedundantKeyframes(t, 0.001);
    // Bezier middle key must survive.
    expect(t.keyframes.length).toBe(3);
    expect(t.keyframes[1]?.interp).toBe(Interp.Bezier);
  });
});
