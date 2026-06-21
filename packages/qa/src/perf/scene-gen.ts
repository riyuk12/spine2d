/**
 * Synthetic scene generator for benchmarks. Produces deterministic scenes
 * sized at the canonical 1/10/100/500-element rungs so perf numbers are
 * comparable across runs.
 *
 * The output mirrors the runtime's in-memory shape closely enough to feed
 * into bench tooling without needing the full .s2d encode/decode round-trip.
 */

export interface BenchBone {
  parent: number;
  length: number;
  /** Local TRS at rest: [tx, ty, rot (rad), sx, sy]. */
  rest: [number, number, number, number, number];
}

export interface BenchVertex {
  x: number;
  y: number;
  u: number;
  v: number;
  boneIndices: [number, number, number, number];
  weights: [number, number, number, number]; // 0..255, sum = 255
}

export interface BenchMesh {
  vertices: BenchVertex[];
  indices: number[]; // triangle list
}

export interface BenchElement {
  id: string;
  bones: BenchBone[];
  mesh: BenchMesh;
}

export interface BenchScene {
  name: string;
  width: number;
  height: number;
  elements: BenchElement[];
  /** Total bone count across the scene. */
  totalBones: number;
  /** Total vertex count across the scene. */
  totalVertices: number;
  /** Total triangle count across the scene. */
  totalTriangles: number;
}

export interface SceneGenOptions {
  elements: number;
  bonesPerElement?: number;
  verticesPerElement?: number;
  /** Canvas footprint. Default 1080x1920 (portrait mobile). */
  width?: number;
  height?: number;
  /** Seed for deterministic placement. Default 0xC0FFEE. */
  seed?: number;
  /** Optional name suffix for reporting. */
  name?: string;
}

/** Mulberry32 — small deterministic PRNG. */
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

function makeBones(count: number, rand: () => number): BenchBone[] {
  const bones: BenchBone[] = [];
  for (let i = 0; i < count; i++) {
    bones.push({
      parent: i === 0 ? -1 : Math.floor(rand() * i),
      length: 10 + rand() * 40,
      rest: [
        (rand() - 0.5) * 20,
        (rand() - 0.5) * 20,
        (rand() - 0.5) * Math.PI,
        1,
        1,
      ],
    });
  }
  return bones;
}

function makeMesh(
  vertexCount: number,
  boneCount: number,
  rand: () => number,
): BenchMesh {
  // Lay vertices on a roughly-square grid for stable triangulation.
  const cols = Math.max(2, Math.ceil(Math.sqrt(vertexCount)));
  const rows = Math.max(2, Math.ceil(vertexCount / cols));
  const vertices: BenchVertex[] = [];

  for (let r = 0; r < rows && vertices.length < vertexCount; r++) {
    for (let c = 0; c < cols && vertices.length < vertexCount; c++) {
      const u = c / (cols - 1);
      const v = r / (rows - 1);

      const b0 = Math.floor(rand() * boneCount);
      const b1 = Math.floor(rand() * boneCount);
      const b2 = Math.floor(rand() * boneCount);
      const b3 = Math.floor(rand() * boneCount);

      // 4 random weights normalised to sum 255.
      let w0 = Math.floor(rand() * 255);
      let w1 = Math.floor(rand() * 255);
      let w2 = Math.floor(rand() * 255);
      let w3 = Math.floor(rand() * 255);
      const sum = w0 + w1 + w2 + w3 || 1;
      w0 = Math.round((w0 / sum) * 255);
      w1 = Math.round((w1 / sum) * 255);
      w2 = Math.round((w2 / sum) * 255);
      w3 = 255 - w0 - w1 - w2;

      vertices.push({
        x: u * 100,
        y: v * 100,
        u,
        v,
        boneIndices: [b0, b1, b2, b3],
        weights: [w0, w1, w2, w3],
      });
    }
  }

  const indices: number[] = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const cIdx = a + cols;
      const d = cIdx + 1;
      if (b < vertices.length && cIdx < vertices.length && d < vertices.length) {
        indices.push(a, b, cIdx, b, d, cIdx);
      }
    }
  }

  return { vertices, indices };
}

/**
 * Build a deterministic synthetic scene.
 *
 * `elements` is the headline knob; the canonical rungs are 1, 10, 100, 500.
 */
export function generateScene(opts: SceneGenOptions): BenchScene {
  const {
    elements,
    bonesPerElement = 16,
    verticesPerElement = 64,
    width = 1080,
    height = 1920,
    seed = 0xc0ffee,
    name,
  } = opts;

  const rand = mulberry32(seed);
  const els: BenchElement[] = [];

  for (let i = 0; i < elements; i++) {
    const bones = makeBones(bonesPerElement, rand);
    const mesh = makeMesh(verticesPerElement, bonesPerElement, rand);
    els.push({ id: `el-${i.toString(16).padStart(4, '0')}`, bones, mesh });
  }

  const totalBones = els.reduce((n, e) => n + e.bones.length, 0);
  const totalVertices = els.reduce((n, e) => n + e.mesh.vertices.length, 0);
  const totalTriangles = els.reduce((n, e) => n + e.mesh.indices.length / 3, 0);

  return {
    name: name ?? `synthetic-${elements}`,
    width,
    height,
    elements: els,
    totalBones,
    totalVertices,
    totalTriangles,
  };
}

/** Canonical rungs used by the bench harness and the CI perf gate. */
export const CANONICAL_RUNGS = [1, 10, 100, 500] as const;
export type CanonicalRung = (typeof CANONICAL_RUNGS)[number];

export function generateCanonicalScenes(): Record<CanonicalRung, BenchScene> {
  const out: Partial<Record<CanonicalRung, BenchScene>> = {};
  for (const r of CANONICAL_RUNGS) {
    out[r] = generateScene({ elements: r, name: `canonical-${r}` });
  }
  return out as Record<CanonicalRung, BenchScene>;
}
