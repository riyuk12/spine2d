import { describe, expect, it } from 'vitest';

import type { Mesh } from '@s2d/mesh';
import { createSkeleton, solveFK } from '@s2d/skeleton';

import { autoWeight } from '../auto-weight.js';
import { dequantizeBinding } from '../quantize.js';
import { validateBinding } from '../validate.js';
import { INFLUENCES_PER_VERTEX, WEIGHT_UNORM_MAX } from '../types.js';

/**
 * Build a tiny test rig + mesh:
 *
 *   bone 0 (root) sits at origin, length 0
 *   bone 1 ("left")  is translated -5 along X, length 0
 *   bone 2 ("right") is translated +5 along X, length 0
 *
 * Mesh is two vertices placed exactly at the two end bones, so the
 * auto-weight distribution should clearly favour the nearer bone per
 * vertex.
 */
function setupRig() {
  const leftBind = identityWith(-5, 0);
  const rightBind = identityWith(5, 0);
  const sk = createSkeleton([
    { name: 'root', length: 0 },
    { name: 'left', parent: 'root', length: 0, bindLocal: leftBind },
    { name: 'right', parent: 'root', length: 0, bindLocal: rightBind },
  ]);
  solveFK(sk, /* force */ true);
  const mesh: Mesh = {
    vertices: new Float32Array([
      // left vertex (near "left" bone)
      -5, 0, 0, 0,
      // right vertex (near "right" bone)
      5, 0, 1, 1,
    ]),
    indices: new Uint16Array([]),
  };
  return { sk, mesh };
}

function identityWith(tx: number, ty: number) {
  // skeleton package uses 6-float column-major 2x3:
  // [a, b, c, d, tx, ty]
  return new Float32Array([1, 0, 0, 1, tx, ty]);
}

describe('autoWeight', () => {
  it('produces a valid SkinBinding with sum-to-255 weights per vertex', () => {
    const { sk, mesh } = setupRig();
    const bind = autoWeight(mesh, sk, { meshId: 'm1' });

    expect(bind.vertexCount).toBe(2);
    expect(bind.boneIndices.length).toBe(2 * INFLUENCES_PER_VERTEX);
    expect(bind.weights.length).toBe(2 * INFLUENCES_PER_VERTEX);

    for (let v = 0; v < 2; v++) {
      let sum = 0;
      for (let k = 0; k < INFLUENCES_PER_VERTEX; k++) {
        sum += bind.weights[v * INFLUENCES_PER_VERTEX + k]!;
      }
      expect(sum).toBe(WEIGHT_UNORM_MAX);
    }
  });

  it('assigns highest influence to the nearest bone for each vertex', () => {
    const { sk, mesh } = setupRig();
    const bind = autoWeight(mesh, sk, { meshId: 'm1', sigmaScale: 0.3 });

    // Vertex 0 sits on the "left" bone (index 1) — slot 0 should be bone 1.
    expect(bind.boneIndices[0]).toBe(1);
    // Vertex 1 sits on the "right" bone (index 2) — slot 0 should be bone 2.
    expect(bind.boneIndices[INFLUENCES_PER_VERTEX]).toBe(2);
  });

  it('passes validation against the renderer contract', () => {
    const { sk, mesh } = setupRig();
    const bind = autoWeight(mesh, sk, { meshId: 'm1' });
    const issues = validateBinding(bind, { boneCount: sk.bones.length });
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('round-trips through dequantizeBinding preserving the dominant bone', () => {
    const { sk, mesh } = setupRig();
    const bind = autoWeight(mesh, sk, { meshId: 'm1', sigmaScale: 0.3 });
    const layers = dequantizeBinding(bind, sk.bones.length);

    // For vertex 0, layer for bone 1 should hold the largest float value.
    const v0Vals = layers.map((l) => l.values[0]!);
    const v0Max = v0Vals.indexOf(Math.max(...v0Vals));
    expect(v0Max).toBe(1);

    // For vertex 1, bone 2 should dominate.
    const v1Vals = layers.map((l) => l.values[1]!);
    const v1Max = v1Vals.indexOf(Math.max(...v1Vals));
    expect(v1Max).toBe(2);
  });
});
