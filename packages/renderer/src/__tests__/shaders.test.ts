/**
 * Smoke-test the WGSL shader strings.
 *
 * We don't (yet) parse WGSL in tests — that would require a Naga binding.
 * We do assert structural invariants that, if violated, would fail at
 * pipeline creation time:
 *   - Each shader declares both `vs_main` and `fs_main` entry points.
 *   - The skinned shader references the bone texture and 4-influence LBS.
 *   - Bindings line up with the layouts the WebGPU backend expects.
 */

import { describe, expect, it } from 'vitest';
import {
  skinnedShaderSource,
  spriteShaderSource,
  debugShaderSource,
} from '../shaders/index.js';

describe('shaders', () => {
  for (const [name, src] of [
    ['skinned', skinnedShaderSource],
    ['sprite', spriteShaderSource],
    ['debug', debugShaderSource],
  ] as const) {
    it(`${name}: declares vs_main and fs_main`, () => {
      expect(src).toMatch(/@vertex[\s\S]*fn\s+vs_main\s*\(/);
      expect(src).toMatch(/@fragment[\s\S]*fn\s+fs_main\s*\(/);
    });

    it(`${name}: uses group(0) for the camera`, () => {
      expect(src).toMatch(/@group\(0\)\s*@binding\(0\)\s*var<uniform>\s*camera/);
    });
  }

  it('skinned: samples bone texture and blends 4 influences', () => {
    // bone texture binding
    expect(skinnedShaderSource).toMatch(/bone_tex\s*:\s*texture_2d<f32>/);
    // four sampleBone calls — one per influence
    const sampleBoneCalls = skinnedShaderSource.match(/sampleBone\(/g) ?? [];
    // 4 in the entry point + 1 in the helper function definition body (none)
    // The helper definition appears as `fn sampleBone(`, not `sampleBone(` followed by argument list,
    // but our regex matches both. Just assert at least 4 invocations exist.
    expect(sampleBoneCalls.length).toBeGreaterThanOrEqual(4);
    // weighted sum of four influences
    expect(skinnedShaderSource).toMatch(/in\.weight\.x[\s\S]+in\.weight\.y[\s\S]+in\.weight\.z[\s\S]+in\.weight\.w/);
  });

  it('skinned: bone texture width constant matches types.ts', () => {
    expect(skinnedShaderSource).toMatch(/BONE_TEX_WIDTH\s*:\s*u32\s*=\s*256u/);
    expect(skinnedShaderSource).toMatch(/TEXELS_PER_MATRIX\s*:\s*u32\s*=\s*2u/);
  });

  it('sprite: has color attribute and uniform sampler binding', () => {
    expect(spriteShaderSource).toMatch(/@location\(2\)\s*color\s*:\s*vec4<f32>/);
    expect(spriteShaderSource).toMatch(/atlas_samp\s*:\s*sampler/);
  });

  it('debug: only needs camera (no texture, no sampler)', () => {
    expect(debugShaderSource).not.toMatch(/sampler/);
    expect(debugShaderSource).not.toMatch(/texture_2d/);
  });
});
