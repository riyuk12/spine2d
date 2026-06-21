import { describe, expect, it } from 'vitest';
import { sampleDeform, type DeformTrack } from '../deform-sampler.js';
import { TrackType } from '../types.js';
import { key, track } from './fixtures.js';

describe('sampleDeform', () => {
  it('writes only listed vertices, interpolates linearly', () => {
    const deform: DeformTrack = {
      meshIndex: 0,
      vertexIndices: new Uint16Array([2, 5]),
      track: track(TrackType.Deform, 0, [
        key(0, [0, 0, 0, 0]),
        key(1000, [10, 20, 30, 40]),
      ]),
    };
    const offsets = new Float32Array(8 * 2); // 8 mesh verts
    offsets.fill(99); // canary
    sampleDeform(deform, 500, offsets, 0);
    // Indices 2 and 5 -> offset pairs at (4,5) and (10,11)
    expect(offsets[4]).toBeCloseTo(5);
    expect(offsets[5]).toBeCloseTo(10);
    expect(offsets[10]).toBeCloseTo(15);
    expect(offsets[11]).toBeCloseTo(20);
    // Other vertices untouched.
    expect(offsets[0]).toBe(99);
    expect(offsets[6]).toBe(99);
  });
});
