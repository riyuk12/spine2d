import { describe, expect, it } from 'vitest';
import * as m from '../index.js';

describe('barrel index', () => {
  it('exports each namespace', () => {
    expect(m.vec2).toBeDefined();
    expect(m.vec3).toBeDefined();
    expect(m.vec4).toBeDefined();
    expect(m.mat3).toBeDefined();
    expect(m.mat4).toBeDefined();
    expect(m.quat).toBeDefined();
    expect(m.aabb).toBeDefined();
    expect(m.bezier).toBeDefined();
    expect(m.quantize).toBeDefined();
    expect(m.pool).toBeDefined();
    expect(typeof m.EPSILON).toBe('number');
  });
});
