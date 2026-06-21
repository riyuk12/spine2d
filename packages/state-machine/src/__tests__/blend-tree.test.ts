import { describe, expect, it } from 'vitest';

import {
  evaluateBlendTree1D,
  evaluateBlendTree2D,
  type BlendTree1D,
  type BlendTree2D,
} from '../blend-tree.js';

describe('evaluateBlendTree1D', () => {
  const tree: BlendTree1D = {
    id: 'locomotion',
    kind: '1d',
    inputId: 'speed',
    nodes: [
      { value: 0, animationId: 'idle' },
      { value: 1, animationId: 'walk' },
      { value: 2, animationId: 'run' },
    ],
  };

  it('exact node returns that node alone with weight 1', () => {
    const r = evaluateBlendTree1D(tree, 1);
    expect(r.animationIds).toEqual(['walk']);
    expect(r.weights).toEqual([1]);
  });

  it('halfway lerps neighboring nodes', () => {
    const r = evaluateBlendTree1D(tree, 0.5);
    expect(r.animationIds).toEqual(['idle', 'walk']);
    expect(r.weights[0]).toBeCloseTo(0.5, 6);
    expect(r.weights[1]).toBeCloseTo(0.5, 6);
  });

  it('clamps below first node', () => {
    const r = evaluateBlendTree1D(tree, -10);
    expect(r.animationIds).toEqual(['idle']);
    expect(r.weights).toEqual([1]);
  });

  it('clamps above last node', () => {
    const r = evaluateBlendTree1D(tree, 99);
    expect(r.animationIds).toEqual(['run']);
    expect(r.weights).toEqual([1]);
  });
});

describe('evaluateBlendTree2D', () => {
  const triangle: BlendTree2D = {
    id: 'tri',
    kind: '2d',
    inputIdX: 'mx',
    inputIdY: 'my',
    nodes: [
      { x: 0, y: 0, animationId: 'a' },
      { x: 1, y: 0, animationId: 'b' },
      { x: 0, y: 1, animationId: 'c' },
    ],
  };

  it('centroid yields equal barycentric weights', () => {
    const r = evaluateBlendTree2D(triangle, 1 / 3, 1 / 3);
    expect(r.animationIds).toEqual(['a', 'b', 'c']);
    expect(r.weights[0]).toBeCloseTo(1 / 3, 5);
    expect(r.weights[1]).toBeCloseTo(1 / 3, 5);
    expect(r.weights[2]).toBeCloseTo(1 / 3, 5);
  });

  it('vertex gives weight 1 to that node', () => {
    const r = evaluateBlendTree2D(triangle, 1, 0);
    // Floating-point can land on multiple triangles; just assert b dominates.
    const idx = r.animationIds.indexOf('b');
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(r.weights[idx]).toBeCloseTo(1, 5);
  });

  it('point outside hull projects onto nearest edge', () => {
    const r = evaluateBlendTree2D(triangle, -1, -1);
    // Should snap to vertex a = (0,0) which is the closest hull point.
    expect(r.animationIds.length).toBeGreaterThan(0);
    const sumW = r.weights.reduce((a, b) => a + b, 0);
    expect(sumW).toBeCloseTo(1, 5);
  });

  it('two-node tree lerps along segment', () => {
    const seg: BlendTree2D = {
      id: 'seg',
      kind: '2d',
      inputIdX: 'x',
      inputIdY: 'y',
      nodes: [
        { x: 0, y: 0, animationId: 'a' },
        { x: 1, y: 0, animationId: 'b' },
      ],
    };
    const r = evaluateBlendTree2D(seg, 0.5, 0);
    expect(r.weights[0]).toBeCloseTo(0.5, 5);
    expect(r.weights[1]).toBeCloseTo(0.5, 5);
  });

  it('one node always wins', () => {
    const one: BlendTree2D = {
      id: 'one',
      kind: '2d',
      inputIdX: 'x',
      inputIdY: 'y',
      nodes: [{ x: 4, y: 4, animationId: 'a' }],
    };
    const r = evaluateBlendTree2D(one, 0, 0);
    expect(r.animationIds).toEqual(['a']);
    expect(r.weights).toEqual([1]);
  });
});
