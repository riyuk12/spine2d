import { describe, expect, it } from 'vitest';

import {
  dequantizeBinding,
  findIsolatedVertices,
  quantizeWeights,
} from '../quantize.js';
import {
  INFLUENCES_PER_VERTEX,
  WEIGHT_UNORM_MAX,
  type WeightLayer,
} from '../types.js';

describe('quantizeWeights', () => {
  it('produces sum-to-255 per vertex', () => {
    // Two vertices, three bones with arbitrary positive values.
    const layers: WeightLayer[] = [
      { boneIndex: 0, values: new Float32Array([0.5, 0.1]) },
      { boneIndex: 1, values: new Float32Array([0.3, 0.6]) },
      { boneIndex: 2, values: new Float32Array([0.2, 0.3]) },
    ];
    const bind = quantizeWeights(layers, 2, 'm');
    for (let v = 0; v < 2; v++) {
      let s = 0;
      for (let k = 0; k < INFLUENCES_PER_VERTEX; k++) {
        s += bind.weights[v * INFLUENCES_PER_VERTEX + k]!;
      }
      expect(s).toBe(WEIGHT_UNORM_MAX);
    }
  });

  it('places the dominant bone in slot 0 and round-trips through dequantize', () => {
    // Bone 5 dominates vertex 0; bone 1 dominates vertex 1.
    const layers: WeightLayer[] = [
      { boneIndex: 1, values: new Float32Array([0.1, 0.9]) },
      { boneIndex: 5, values: new Float32Array([0.9, 0.1]) },
    ];
    const bind = quantizeWeights(layers, 2, 'mesh-a');
    expect(bind.meshId).toBe('mesh-a');
    expect(bind.boneIndices[0]).toBe(5);
    expect(bind.boneIndices[INFLUENCES_PER_VERTEX]).toBe(1);

    const restored = dequantizeBinding(bind, 8);
    // restored[5].values[0] should be the dominant influence on vertex 0.
    expect(restored[5]!.values[0]!).toBeGreaterThan(restored[1]!.values[0]!);
    expect(restored[1]!.values[1]!).toBeGreaterThan(restored[5]!.values[1]!);
  });

  it('falls back to bone 0 with full weight when a vertex has zero influence', () => {
    const layers: WeightLayer[] = [
      { boneIndex: 3, values: new Float32Array([0, 1]) },
    ];
    const bind = quantizeWeights(layers, 2, 'm');
    // Vertex 0: bone 3 had weight 0 → fallback (bone 0, 255).
    expect(bind.boneIndices[0]).toBe(0);
    expect(bind.weights[0]).toBe(WEIGHT_UNORM_MAX);
    // Vertex 1: bone 3 dominates.
    expect(bind.boneIndices[INFLUENCES_PER_VERTEX]).toBe(3);
    expect(bind.weights[INFLUENCES_PER_VERTEX]).toBe(WEIGHT_UNORM_MAX);
  });

  it('findIsolatedVertices flags vertices with no positive influence', () => {
    const layers: WeightLayer[] = [
      { boneIndex: 0, values: new Float32Array([0, 0.5]) },
      { boneIndex: 1, values: new Float32Array([0, 0.5]) },
    ];
    const issues = findIsolatedVertices(layers, 2);
    expect(issues.length).toBe(1);
    expect(issues[0]!.vertex).toBe(0);
    expect(issues[0]!.code).toBe('isolated-vertex');
  });

  it('throws on layer length mismatch', () => {
    const layers: WeightLayer[] = [
      { boneIndex: 0, values: new Float32Array([0.5]) },
    ];
    expect(() => quantizeWeights(layers, 3, 'm')).toThrow(/expected 3/);
  });
});
