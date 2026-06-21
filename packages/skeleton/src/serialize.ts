/**
 * Skeleton serialization helpers.
 *
 * Two representations exist:
 *
 *   - **Document form** (`SkeletonDoc`) — UUID-keyed, parent-by-id, used by
 *     the editor's document model (Module 11). Human-readable, VCS-friendly,
 *     persisted in `.s2dproj`.
 *
 *   - **Binary form** (`SkeletonBin`) — integer-indexed, used by the
 *     `.s2d` flatbuffers schema (Module 3). Compact, zero-parse load.
 *
 * These functions are pure: no I/O, no global state, deterministic. They
 * round-trip exactly (document -> runtime -> document, modulo bone ordering
 * which becomes topological).
 */

import { createSkeleton } from './skeleton.js';
import { type Bone, type BoneDesc, NO_PARENT, type Skeleton } from './types.js';

// ---------------------------------------------------------------------------
// Document form
// ---------------------------------------------------------------------------

export interface BoneDoc {
  id: string;
  name: string;
  /** Parent bone id, or `null` for a root. */
  parentId: string | null;
  length: number;
  /** Bind-pose local TRS as a 6-element compact affine. */
  bindLocal: number[];
}

export interface SkeletonDoc {
  bones: BoneDoc[];
}

// ---------------------------------------------------------------------------
// Binary form
// ---------------------------------------------------------------------------

export interface BoneBin {
  name: string;
  parent: number;
  length: number;
  /** Bind-pose local affine, 6 floats. */
  bindLocal: Float32Array;
}

export interface SkeletonBin {
  bones: BoneBin[];
}

// ---------------------------------------------------------------------------
// Document <-> Skeleton
// ---------------------------------------------------------------------------

/**
 * Convert a document-form skeleton (string-id refs) to a live `Skeleton`.
 *
 * Bones may appear in any order in the document — `createSkeleton`
 * topologically re-sorts them. The returned `idToIndex` map lets the
 * editor translate UUIDs to runtime indices.
 */
export function fromDoc(doc: SkeletonDoc): { skeleton: Skeleton; idToIndex: Map<string, number> } {
  const idToInputIndex = new Map<string, number>();
  for (let i = 0; i < doc.bones.length; i++) {
    const b = doc.bones[i]!;
    if (idToInputIndex.has(b.id)) {
      throw new Error(`fromDoc: duplicate bone id "${b.id}"`);
    }
    idToInputIndex.set(b.id, i);
  }
  const descs: BoneDesc[] = doc.bones.map((b) => {
    let parentIndex: number = NO_PARENT;
    if (b.parentId != null) {
      const pi = idToInputIndex.get(b.parentId);
      if (pi === undefined) {
        throw new Error(`fromDoc: bone "${b.id}" references unknown parent "${b.parentId}"`);
      }
      parentIndex = pi;
    }
    return {
      name: b.name,
      parentIndex,
      length: b.length,
      bindLocal: b.bindLocal,
    };
  });
  const skeleton = createSkeleton(descs);
  // Build idToIndex by walking docs and finding each by name in the
  // produced skeleton (createSkeleton may have reordered).
  const nameToIdx = new Map<string, number>();
  for (let i = 0; i < skeleton.bones.length; i++) nameToIdx.set(skeleton.bones[i]!.name, i);
  const idToIndex = new Map<string, number>();
  for (const b of doc.bones) idToIndex.set(b.id, nameToIdx.get(b.name)!);
  return { skeleton, idToIndex };
}

/**
 * Convert a live `Skeleton` to document form. The caller supplies an
 * `indexToId` mapping (the document layer owns UUID generation). Bones are
 * emitted in topological order (matching the skeleton).
 */
export function toDoc(skeleton: Skeleton, indexToId: (index: number) => string): SkeletonDoc {
  const docs: BoneDoc[] = skeleton.bones.map((b, i) => ({
    id: indexToId(i),
    name: b.name,
    parentId: b.parent === NO_PARENT ? null : indexToId(b.parent),
    length: b.length,
    bindLocal: Array.from(b.bindLocal),
  }));
  return { bones: docs };
}

// ---------------------------------------------------------------------------
// Binary <-> Skeleton
// ---------------------------------------------------------------------------

/**
 * Convert a binary-form skeleton (index refs) to a live `Skeleton`.
 *
 * Bones in the binary form are expected to already be in topological order
 * (the export pipeline guarantees this). This function validates and
 * forwards to `createSkeleton`.
 */
export function fromBin(bin: SkeletonBin): Skeleton {
  // Validate topo order: every bone's parent index is < its own index.
  for (let i = 0; i < bin.bones.length; i++) {
    const b = bin.bones[i]!;
    if (b.parent !== NO_PARENT && b.parent >= i) {
      throw new Error(
        `fromBin: bone ${i} ("${b.name}") has parent ${b.parent} which is not earlier in topo order`,
      );
    }
  }
  const descs: BoneDesc[] = bin.bones.map((b) => ({
    name: b.name,
    parentIndex: b.parent,
    length: b.length,
    bindLocal: b.bindLocal,
  }));
  return createSkeleton(descs);
}

/**
 * Convert a live `Skeleton` to binary form. The skeleton is already topo-
 * ordered, so the parent indices map straight through.
 *
 * The output borrows the skeleton's `bindLocal` buffers by reference. If the
 * caller plans to mutate the skeleton after this call, pass `copy: true`.
 */
export function toBin(skeleton: Skeleton, opts?: { copy?: boolean }): SkeletonBin {
  const copy = opts?.copy === true;
  const bones: BoneBin[] = skeleton.bones.map((b) => ({
    name: b.name,
    parent: b.parent,
    length: b.length,
    bindLocal: copy ? new Float32Array(b.bindLocal) : b.bindLocal,
  }));
  return { bones };
}

// ---------------------------------------------------------------------------
// Doc <-> Bin direct conversion (used by export pipeline)
// ---------------------------------------------------------------------------

/**
 * Convenience: doc -> bin. Routes through a live Skeleton (so the topo
 * sort and bindLocal validation happen exactly once, in one place).
 */
export function docToBin(doc: SkeletonDoc): SkeletonBin {
  const { skeleton } = fromDoc(doc);
  return toBin(skeleton, { copy: true });
}

/**
 * Snapshot a single bone's runtime state as a plain object (useful for
 * debug logs and golden-image tests). Does not allocate matrices.
 */
export function snapshotBone(b: Bone): {
  name: string;
  parent: number;
  length: number;
  local: number[];
  world: number[];
  dirty: boolean;
} {
  return {
    name: b.name,
    parent: b.parent,
    length: b.length,
    local: Array.from(b.local),
    world: Array.from(b.world),
    dirty: b.dirty,
  };
}

