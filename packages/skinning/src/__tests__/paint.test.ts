import { describe, expect, it } from 'vitest';

import type { Mesh } from '@s2d/mesh';

import { applyBrush, smoothWeights } from '../paint.js';
import type { PaintBrush, WeightLayer } from '../types.js';

function gridMesh(): Mesh {
  // 3 vertices in a row along X, evenly spaced.
  return {
    vertices: new Float32Array([
      -1, 0, 0, 0,
      0, 0, 0.5, 0,
      1, 0, 1, 0,
    ]),
    indices: new Uint16Array([0, 1, 2]),
  };
}

function emptyLayer(n: number): WeightLayer {
  return { boneIndex: 0, values: new Float32Array(n) };
}

describe('applyBrush', () => {
  it('replace mode at center sets the vertex to the brush strength', () => {
    const mesh = gridMesh();
    const layer = emptyLayer(3);
    const brush: PaintBrush = {
      radius: 0.5,
      falloff: 'constant',
      strength: 0.7,
      mode: 'replace',
    };
    const next = applyBrush(layer, mesh, { x: 0, y: 0 }, brush);
    expect(next).not.toBe(layer); // pure: new identity
    expect(next.values[1]).toBeCloseTo(0.7, 6);
    expect(next.values[0]).toBe(0); // outside radius
    expect(next.values[2]).toBe(0);
  });

  it('returns the original layer when nothing is in range', () => {
    const mesh = gridMesh();
    const layer = emptyLayer(3);
    const brush: PaintBrush = {
      radius: 0.1,
      falloff: 'gaussian',
      strength: 1,
      mode: 'add',
    };
    const next = applyBrush(layer, mesh, { x: 100, y: 100 }, brush);
    expect(next).toBe(layer); // identical reference — no allocation
  });

  it('add mode increases the value but clamps to 1', () => {
    const mesh = gridMesh();
    const layer: WeightLayer = { boneIndex: 0, values: new Float32Array([0, 0.8, 0]) };
    const brush: PaintBrush = {
      radius: 0.1,
      falloff: 'constant',
      strength: 0.5,
      mode: 'add',
    };
    const next = applyBrush(layer, mesh, { x: 0, y: 0 }, brush);
    expect(next.values[1]).toBe(1);
  });
});

describe('smoothWeights', () => {
  it('Laplacian smoothing diffuses a spike into neighbours', () => {
    // Adjacency list: linear chain 0-1-2.
    const adj: number[][] = [[1], [0, 2], [1]];
    const layer: WeightLayer = { boneIndex: 0, values: new Float32Array([0, 1, 0]) };
    const out = smoothWeights(layer, 3, adj, 1);
    // After one umbrella pass:
    //   v0 = (0 + 1) / 2 = 0.5
    //   v1 = (1 + 0 + 0) / 3 = 0.333
    //   v2 = (0 + 1) / 2 = 0.5
    expect(out.values[0]).toBeCloseTo(0.5, 6);
    expect(out.values[1]).toBeCloseTo(1 / 3, 6);
    expect(out.values[2]).toBeCloseTo(0.5, 6);
  });

  it('returns input unchanged for zero iterations', () => {
    const adj: number[][] = [[1], [0]];
    const layer: WeightLayer = { boneIndex: 0, values: new Float32Array([0.4, 0.6]) };
    const out = smoothWeights(layer, 2, adj, 0);
    expect(out).toBe(layer);
  });
});
