import type { BenchBone, BenchElement, BenchMesh, BenchScene, BenchVertex } from '../perf/scene-gen.js';

/**
 * Fuzz-scene generator. Unlike `generateScene` from `perf/scene-gen.ts`,
 * this produces *valid-but-weird* scenes intended to stress the validator,
 * sampler, and skinning math:
 *
 *   - Degenerate triangles (two coincident vertices).
 *   - Extreme weights (one bone at 255, rest at 0, or all near-equal).
 *   - Near-zero bone lengths.
 *   - Bones with rotations at exactly ±π / very large values.
 *   - Zero-area UV ranges.
 *
 * All output still passes the structural shape contract — only the values
 * are pathological. Tests should assert that validators reject what they
 * must reject and that runtimes never crash on what they must accept.
 */

export interface FuzzOptions {
  seed?: number;
  elements?: number;
  bonesPerElement?: number;
  verticesPerElement?: number;
  /** Probability (0..1) that any given vertex is part of a degenerate triangle. */
  degenerateRate?: number;
  /** Probability (0..1) that any given bone gets a near-zero length. */
  zeroLengthRate?: number;
  /** Probability (0..1) that any given vertex gets extreme weights. */
  extremeWeightRate?: number;
}

function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fuzzBones(count: number, rand: () => number, zeroRate: number): BenchBone[] {
  const bones: BenchBone[] = [];
  for (let i = 0; i < count; i++) {
    const zero = rand() < zeroRate;
    bones.push({
      parent: i === 0 ? -1 : Math.floor(rand() * i),
      length: zero ? 1e-7 : 1 + rand() * 200,
      rest: [
        (rand() - 0.5) * 4000,
        (rand() - 0.5) * 4000,
        // Push rotation to extremes occasionally.
        rand() < 0.1 ? Math.PI : (rand() - 0.5) * Math.PI * 8,
        rand() < 0.05 ? 1e-4 : 0.1 + rand() * 5,
        rand() < 0.05 ? 1e-4 : 0.1 + rand() * 5,
      ],
    });
  }
  return bones;
}

function fuzzWeights(rand: () => number, extremeRate: number): [number, number, number, number] {
  if (rand() < extremeRate) {
    // One bone owns everything.
    const winner = Math.floor(rand() * 4);
    const out: [number, number, number, number] = [0, 0, 0, 0];
    out[winner] = 255;
    return out;
  }
  // Otherwise random, then re-normalize to 255.
  let w0 = Math.floor(rand() * 256);
  let w1 = Math.floor(rand() * 256);
  let w2 = Math.floor(rand() * 256);
  let w3 = Math.floor(rand() * 256);
  const sum = w0 + w1 + w2 + w3 || 1;
  w0 = Math.round((w0 / sum) * 255);
  w1 = Math.round((w1 / sum) * 255);
  w2 = Math.round((w2 / sum) * 255);
  w3 = 255 - w0 - w1 - w2;
  return [w0, w1, w2, w3];
}

function fuzzMesh(
  vertexCount: number,
  boneCount: number,
  rand: () => number,
  degenerateRate: number,
  extremeWeightRate: number,
): BenchMesh {
  const vertices: BenchVertex[] = [];
  for (let i = 0; i < vertexCount; i++) {
    vertices.push({
      x: (rand() - 0.5) * 1000,
      y: (rand() - 0.5) * 1000,
      u: rand() < 0.05 ? 0 : rand(),
      v: rand() < 0.05 ? 0 : rand(),
      boneIndices: [
        Math.floor(rand() * boneCount),
        Math.floor(rand() * boneCount),
        Math.floor(rand() * boneCount),
        Math.floor(rand() * boneCount),
      ],
      weights: fuzzWeights(rand, extremeWeightRate),
    });
  }

  const indices: number[] = [];
  for (let i = 0; i + 2 < vertexCount; i += 3) {
    if (rand() < degenerateRate) {
      // Degenerate: collapse to a line by repeating a vertex.
      indices.push(i, i, i + 1);
    } else {
      indices.push(i, i + 1, i + 2);
    }
  }

  return { vertices, indices };
}

export function generateFuzzScene(opts: FuzzOptions = {}): BenchScene {
  const {
    seed = Date.now() & 0xffffffff,
    elements = 5,
    bonesPerElement = 8,
    verticesPerElement = 32,
    degenerateRate = 0.1,
    zeroLengthRate = 0.05,
    extremeWeightRate = 0.15,
  } = opts;

  const rand = mulberry32(seed);
  const els: BenchElement[] = [];
  for (let i = 0; i < elements; i++) {
    const bones = fuzzBones(bonesPerElement, rand, zeroLengthRate);
    const mesh = fuzzMesh(verticesPerElement, bonesPerElement, rand, degenerateRate, extremeWeightRate);
    els.push({ id: `fuzz-${seed.toString(16)}-${i}`, bones, mesh });
  }

  const totalBones = els.reduce((n, e) => n + e.bones.length, 0);
  const totalVertices = els.reduce((n, e) => n + e.mesh.vertices.length, 0);
  const totalTriangles = els.reduce((n, e) => n + e.mesh.indices.length / 3, 0);

  return {
    name: `fuzz-seed-${seed.toString(16)}`,
    width: 1024,
    height: 1024,
    elements: els,
    totalBones,
    totalVertices,
    totalTriangles,
  };
}

/**
 * Build a deterministic batch of fuzz scenes for property tests.
 * Each test run iterates over these and asserts invariants
 * (no NaN, sampler doesn't crash, validator flags expected issues).
 */
export function* fuzzBatch(count: number, baseSeed = 1): Generator<BenchScene> {
  for (let i = 0; i < count; i++) {
    yield generateFuzzScene({ seed: baseSeed + i });
  }
}
