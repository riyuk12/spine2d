/**
 * Core skeleton operations: construction, FK, dirty propagation, skinning
 * matrix packing.
 *
 * See `types.ts` for the matrix and ordering conventions; see `CONTRACT.md`
 * for the full public-API spec.
 */

import * as mat3 from './internal/mat3.js';
import { type Bone, type BoneDesc, NO_PARENT, type Skeleton } from './types.js';

/**
 * Construct a skeleton from an array of `BoneDesc`s.
 *
 * Steps:
 *   1. Resolve parent references (`parent` name -> input index).
 *   2. Validate (no cycles, no dangling parents).
 *   3. Topologically sort so every parent comes before its children.
 *   4. Allocate matrices, copy `bindLocal`, set `local := bindLocal`.
 *   5. Run one FK pass to populate `world`.
 *   6. Precompute `inverseBind = invert(bindWorld)`.
 *
 * Returns a fully initialised, clean skeleton.
 */
export function createSkeleton(boneDescs: readonly BoneDesc[]): Skeleton {
  const n = boneDescs.length;
  if (n === 0) {
    return { bones: [], rootIndices: [] };
  }

  // ---- 1. Resolve parents to input indices. ----
  const nameToInputIndex = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const desc = boneDescs[i]!;
    if (nameToInputIndex.has(desc.name)) {
      throw new Error(`createSkeleton: duplicate bone name "${desc.name}"`);
    }
    nameToInputIndex.set(desc.name, i);
  }

  const parentInputIdx = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const desc = boneDescs[i]!;
    let p = NO_PARENT;
    if (typeof desc.parentIndex === 'number') {
      p = desc.parentIndex;
      if (p !== NO_PARENT && (p < 0 || p >= n)) {
        throw new Error(
          `createSkeleton: bone "${desc.name}" has out-of-range parentIndex ${p}`,
        );
      }
    } else if (desc.parent != null) {
      const idx = nameToInputIndex.get(desc.parent);
      if (idx === undefined) {
        throw new Error(
          `createSkeleton: bone "${desc.name}" references unknown parent "${desc.parent}"`,
        );
      }
      p = idx;
    }
    if (p === i) {
      throw new Error(`createSkeleton: bone "${desc.name}" is its own parent`);
    }
    parentInputIdx[i] = p;
  }

  // ---- 2 + 3. Topological sort (Kahn's algorithm, stable by input order). ----
  const order = topoSort(parentInputIdx);
  const inputToFinal = new Int32Array(n);
  for (let finalIdx = 0; finalIdx < n; finalIdx++) {
    inputToFinal[order[finalIdx]!] = finalIdx;
  }

  // ---- 4. Allocate bones in topo order. ----
  const bones: Bone[] = new Array(n);
  const rootIndices: number[] = [];
  for (let finalIdx = 0; finalIdx < n; finalIdx++) {
    const inputIdx = order[finalIdx]!;
    const desc = boneDescs[inputIdx]!;
    const parentInput = parentInputIdx[inputIdx]!;
    const parent = parentInput === NO_PARENT ? NO_PARENT : inputToFinal[parentInput]!;
    if (parent === NO_PARENT) rootIndices.push(finalIdx);

    const bindLocal = mat3.createIdentity();
    if (desc.bindLocal) copyInto(bindLocal, desc.bindLocal);
    const local = mat3.createIdentity();
    mat3.copy(local, bindLocal);
    const world = mat3.createIdentity();
    const inverseBind = mat3.createIdentity();

    bones[finalIdx] = {
      parent,
      name: desc.name,
      length: desc.length ?? 0,
      bindLocal,
      local,
      world,
      inverseBind,
      dirty: true,
    };
  }

  const skeleton: Skeleton = { bones, rootIndices };

  // ---- 5. FK pass over bindLocal to compute bindWorld (stored temporarily
  //         in `world`), then capture inverseBind. ----
  solveFK(skeleton, /*force*/ true);
  for (let i = 0; i < n; i++) {
    const b = bones[i]!;
    mat3.invert(b.inverseBind, b.world);
  }

  // ---- 6. Reset local := bindLocal (already true) and mark clean. ----
  for (let i = 0; i < n; i++) bones[i]!.dirty = false;

  return skeleton;
}

/** Topological sort returning the final-order array of input indices.
 *  Stable: among bones whose parent constraints are equally satisfied,
 *  input order is preserved. O(n^2) worst case — fine for the modeled max
 *  of 128 bones per skeleton (PLAN §0). */
function topoSort(parentInputIdx: Int32Array): Int32Array {
  const n = parentInputIdx.length;
  // Repeatedly emit any bone whose parent has already been emitted.
  const emitted = new Uint8Array(n);
  const order = new Int32Array(n);
  let cursor = 0;
  let progress = true;
  while (cursor < n && progress) {
    progress = false;
    for (let i = 0; i < n; i++) {
      if (emitted[i]) continue;
      const p = parentInputIdx[i]!;
      if (p === NO_PARENT || emitted[p]) {
        order[cursor++] = i;
        emitted[i] = 1;
        progress = true;
      }
    }
  }
  if (cursor < n) {
    throw new Error('createSkeleton: bone hierarchy contains a cycle');
  }
  return order;
}

function copyInto(out: Float32Array, src: ArrayLike<number>): void {
  const n = Math.min(out.length, src.length);
  for (let i = 0; i < n; i++) out[i] = src[i]!;
}

/**
 * Forward-kinematics pass. Walks bones in topological order; for each
 * bone, `world = parent.world * local`. Roots get `world = local`.
 *
 * Dirty handling: a bone is recomputed if it is itself dirty, or if its
 * parent was recomputed in this pass (parent-chain dirty propagation).
 * Because bones are stored topologically, a single forward sweep is
 * sufficient.
 *
 * After the pass, all bones are marked clean.
 *
 * @param force when true, recomputes every bone regardless of dirty flags
 *              (used during `createSkeleton` and `resetToBindPose`).
 */
export function solveFK(skeleton: Skeleton, force = false): void {
  const bones = skeleton.bones;
  const n = bones.length;
  // Track which bones got recomputed this pass — children of a recomputed
  // parent must be recomputed even if their own `dirty` was false (e.g. an
  // ancestor was edited but a mid-chain bone hadn't been touched).
  const recomputed = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const b = bones[i]!;
    const parent = b.parent;
    const parentRecomputed = parent !== NO_PARENT && recomputed[parent] === 1;
    if (!force && !b.dirty && !parentRecomputed) continue;

    if (parent === NO_PARENT) {
      mat3.copy(b.world, b.local);
    } else {
      mat3.multiply(b.world, bones[parent]!.world, b.local);
    }
    b.dirty = false;
    recomputed[i] = 1;
  }
}

/**
 * Mark `boneIndex` and all transitive descendants dirty.
 *
 * O(N) worst case but typically O(subtree size) — bones are topologically
 * ordered, so descendants live at indices > boneIndex and can be found in
 * one forward sweep.
 */
export function markDirty(skeleton: Skeleton, boneIndex: number): void {
  const bones = skeleton.bones;
  const n = bones.length;
  if (boneIndex < 0 || boneIndex >= n) return;
  bones[boneIndex]!.dirty = true;
  for (let i = boneIndex + 1; i < n; i++) {
    const b = bones[i]!;
    if (b.parent !== NO_PARENT && bones[b.parent]!.dirty) {
      b.dirty = true;
    }
  }
}

/** Set the local translation of a bone, preserving rotation/scale. */
export function setLocalTranslation(
  skeleton: Skeleton,
  boneIndex: number,
  tx: number,
  ty: number,
): void {
  const b = skeleton.bones[boneIndex]!;
  mat3.setTranslation(b.local, tx, ty);
  markDirty(skeleton, boneIndex);
}

/** Set the local rotation of a bone in radians, preserving translation/scale. */
export function setLocalRotation(
  skeleton: Skeleton,
  boneIndex: number,
  rotRad: number,
): void {
  const b = skeleton.bones[boneIndex]!;
  mat3.setRotation(b.local, rotRad);
  markDirty(skeleton, boneIndex);
}

/** Set the local scale of a bone, preserving translation/rotation. */
export function setLocalScale(
  skeleton: Skeleton,
  boneIndex: number,
  sx: number,
  sy: number,
): void {
  const b = skeleton.bones[boneIndex]!;
  mat3.setScale(b.local, sx, sy);
  markDirty(skeleton, boneIndex);
}

/** Convenience: set local TRS in one call. */
export function setLocalTRS(
  skeleton: Skeleton,
  boneIndex: number,
  tx: number,
  ty: number,
  rotRad: number,
  sx: number,
  sy: number,
): void {
  const b = skeleton.bones[boneIndex]!;
  mat3.fromTRS(b.local, tx, ty, rotRad, sx, sy);
  markDirty(skeleton, boneIndex);
}

/**
 * Floats per bone in the skinning-matrix layout produced by
 * `getSkinningMatrices`. See the function doc for layout details.
 */
export const SKINNING_FLOATS_PER_BONE = 8;

/**
 * Fill `out` with the LBS skinning matrices for every bone in this
 * skeleton, in the renderer's bone-texture layout (PLAN §4).
 *
 * For each bone we compute `S = world * inverseBind`, a 2x3 affine. The
 * renderer samples bone matrices from an `rgba32float` 2D texture; to keep
 * the texel stride aligned and the vertex-shader fetch a simple two-pixel
 * read, each bone is packed into **8 floats** (two RGBA32F texels):
 *
 *   offset 0: S.a   (row 0, col 0)
 *   offset 1: S.b   (row 1, col 0)
 *   offset 2: S.c   (row 0, col 1)
 *   offset 3: S.d   (row 1, col 1)
 *   offset 4: S.tx  (row 0, col 2)
 *   offset 5: S.ty  (row 1, col 2)
 *   offset 6: 0     (padding — keeps the second texel aligned)
 *   offset 7: 0     (padding)
 *
 * This matches §8's `sampleBoneMatrix` shader helper which reads two
 * RGBA32F texels and assembles a 2x3 affine, discarding the padding.
 *
 * @param skeleton must have been FK-solved this frame (call `solveFK` first
 *                 if any locals changed since last solve).
 * @param out      must have at least `bones.length * SKINNING_FLOATS_PER_BONE`
 *                 floats. Throws if too small.
 * @returns the same `out` for chaining.
 */
export function getSkinningMatrices(skeleton: Skeleton, out: Float32Array): Float32Array {
  const bones = skeleton.bones;
  const n = bones.length;
  const required = n * SKINNING_FLOATS_PER_BONE;
  if (out.length < required) {
    throw new Error(
      `getSkinningMatrices: out is too small (${out.length} < ${required})`,
    );
  }
  for (let i = 0; i < n; i++) {
    const b = bones[i]!;
    const w = b.world;
    const ib = b.inverseBind;
    // S = w * ib, inlined to avoid scratch allocation.
    const w0 = w[0]!;
    const w1 = w[1]!;
    const w2 = w[2]!;
    const w3 = w[3]!;
    const w4 = w[4]!;
    const w5 = w[5]!;
    const ib0 = ib[0]!;
    const ib1 = ib[1]!;
    const ib2 = ib[2]!;
    const ib3 = ib[3]!;
    const ib4 = ib[4]!;
    const ib5 = ib[5]!;
    const a = w0 * ib0 + w2 * ib1;
    const b1v = w1 * ib0 + w3 * ib1;
    const c = w0 * ib2 + w2 * ib3;
    const d = w1 * ib2 + w3 * ib3;
    const tx = w0 * ib4 + w2 * ib5 + w4;
    const ty = w1 * ib4 + w3 * ib5 + w5;
    const off = i * SKINNING_FLOATS_PER_BONE;
    out[off + 0] = a;
    out[off + 1] = b1v;
    out[off + 2] = c;
    out[off + 3] = d;
    out[off + 4] = tx;
    out[off + 5] = ty;
    out[off + 6] = 0;
    out[off + 7] = 0;
  }
  return out;
}

/**
 * Reset every bone's `local` back to its `bindLocal`, then run a forced FK
 * pass so `world` reflects the bind pose. After this call `getSkinningMatrices`
 * will produce identity-like matrices (world * inverseBind = I) for every
 * bone — the rest pose.
 */
export function resetToBindPose(skeleton: Skeleton): void {
  const bones = skeleton.bones;
  for (let i = 0; i < bones.length; i++) {
    const b = bones[i]!;
    mat3.copy(b.local, b.bindLocal);
    b.dirty = true;
  }
  solveFK(skeleton, /*force*/ true);
}

/**
 * Compute world-space position of a bone's origin (translation column).
 * Helper for tools and hit-testing.
 */
export function getBoneWorldPosition(
  skeleton: Skeleton,
  boneIndex: number,
  out: Float32Array,
): Float32Array {
  const w = skeleton.bones[boneIndex]!.world;
  out[0] = w[4]!;
  out[1] = w[5]!;
  return out;
}

/**
 * Compute world-space tip position of a bone (origin + length along +X).
 */
export function getBoneWorldTip(
  skeleton: Skeleton,
  boneIndex: number,
  out: Float32Array,
): Float32Array {
  const b = skeleton.bones[boneIndex]!;
  mat3.transformPoint(out, b.world, b.length, 0);
  return out;
}
