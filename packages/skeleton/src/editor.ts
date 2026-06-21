/**
 * Editor-facing helpers — structural mutations and picking that the
 * runtime never needs. Tree-shaken out of the runtime bundle because the
 * runtime imports only the pure pose-evaluation surface (`skeleton.ts` +
 * `types.ts`).
 *
 * All mutations preserve the topological-order invariant: bones are
 * re-sorted after structural changes and the parent-index field is
 * rewritten to use the new positions. Existing matrices are preserved
 * (re-permuted) so the editor doesn't blow away a working pose.
 */

import * as mat3 from './internal/mat3.js';
import { createSkeleton, resetToBindPose, solveFK } from './skeleton.js';
import { type Bone, type BoneDesc, NO_PARENT, type Skeleton } from './types.js';

/**
 * Append a bone to the skeleton.
 *
 * If `parentIndex` is `NO_PARENT`, the bone is a new root.
 *
 * Returns the new bone's index. The skeleton is re-FK'd and the new bone's
 * matrices are initialised to identity local + computed world + inverseBind
 * = identity (so it's neutral for skinning until the user moves it).
 */
export function addBone(
  skeleton: Skeleton,
  spec: { name: string; parentIndex: number; length?: number; bindLocal?: ArrayLike<number> },
): number {
  if (spec.parentIndex !== NO_PARENT) {
    if (spec.parentIndex < 0 || spec.parentIndex >= skeleton.bones.length) {
      throw new Error(`addBone: parentIndex ${spec.parentIndex} out of range`);
    }
  }
  // Children must come after parents in topo order — appending at the end is
  // always valid because no existing bone has this one as a parent yet.
  const bindLocal = mat3.createIdentity();
  if (spec.bindLocal) {
    for (let i = 0; i < Math.min(6, spec.bindLocal.length); i++) {
      bindLocal[i] = spec.bindLocal[i]!;
    }
  }
  const local = mat3.createIdentity();
  mat3.copy(local, bindLocal);
  const world = mat3.createIdentity();
  const inverseBind = mat3.createIdentity();

  const newBone: Bone = {
    parent: spec.parentIndex,
    name: spec.name,
    length: spec.length ?? 0,
    bindLocal,
    local,
    world,
    inverseBind,
    dirty: true,
  };
  const newIndex = skeleton.bones.length;
  skeleton.bones.push(newBone);
  if (spec.parentIndex === NO_PARENT) skeleton.rootIndices.push(newIndex);

  // Compute inverseBind from the current bind world.
  solveFK(skeleton);
  mat3.invert(newBone.inverseBind, newBone.world);
  return newIndex;
}

/**
 * Remove a bone (and all descendants) from the skeleton.
 *
 * Returns the new bone count. Indices of surviving bones are recomputed;
 * if you held bone indices outside the skeleton, remap them via the
 * `indexRemap` callback. `indexRemap[oldIndex] === -1` means "removed".
 */
export function removeBone(
  skeleton: Skeleton,
  boneIndex: number,
  indexRemap?: Int32Array,
): number {
  const bones = skeleton.bones;
  const n = bones.length;
  if (boneIndex < 0 || boneIndex >= n) return n;

  // Mark the doomed subtree.
  const doomed = new Uint8Array(n);
  doomed[boneIndex] = 1;
  for (let i = boneIndex + 1; i < n; i++) {
    if (bones[i]!.parent !== NO_PARENT && doomed[bones[i]!.parent]) doomed[i] = 1;
  }

  // Build a remap from old -> new indices.
  const remap = indexRemap ?? new Int32Array(n);
  let cursor = 0;
  for (let i = 0; i < n; i++) {
    if (doomed[i]) remap[i] = -1;
    else remap[i] = cursor++;
  }

  // Compact in place, rewriting parent indices.
  const survivors: Bone[] = [];
  for (let i = 0; i < n; i++) {
    if (doomed[i]) continue;
    const b = bones[i]!;
    if (b.parent !== NO_PARENT) b.parent = remap[b.parent]!;
    survivors.push(b);
  }
  skeleton.bones = survivors;
  skeleton.rootIndices = [];
  for (let i = 0; i < survivors.length; i++) {
    if (survivors[i]!.parent === NO_PARENT) skeleton.rootIndices.push(i);
  }
  solveFK(skeleton, /*force*/ true);
  return survivors.length;
}

/**
 * Change a bone's parent. Validates no cycle is created, then re-sorts the
 * skeleton topologically. Bone matrices are preserved and re-permuted; the
 * caller can choose to call `resetToBindPose` if the bind pose should be
 * recaptured at the new parent.
 *
 * The `indexRemap` out-parameter, if provided, is populated with the
 * old -> new index mapping (so external bone references can be patched).
 */
export function reparentBone(
  skeleton: Skeleton,
  boneIndex: number,
  newParentIndex: number,
  indexRemap?: Int32Array,
): void {
  const bones = skeleton.bones;
  if (boneIndex < 0 || boneIndex >= bones.length) {
    throw new Error('reparentBone: boneIndex out of range');
  }
  if (newParentIndex !== NO_PARENT) {
    if (newParentIndex < 0 || newParentIndex >= bones.length) {
      throw new Error('reparentBone: newParentIndex out of range');
    }
    // Walk up from newParent to root, fail if we hit `boneIndex`.
    let cursor: number = newParentIndex;
    while (cursor !== NO_PARENT) {
      if (cursor === boneIndex) {
        throw new Error(
          `reparentBone: would create a cycle (bone ${boneIndex} is an ancestor of ${newParentIndex})`,
        );
      }
      cursor = bones[cursor]!.parent;
    }
  }
  bones[boneIndex]!.parent = newParentIndex;

  // Re-sort topologically. Build BoneDesc inputs that preserve current
  // bindLocal + length, then rebuild a new skeleton — and finally copy
  // the runtime matrices over by name.
  const oldByName = new Map<string, Bone>();
  for (let i = 0; i < bones.length; i++) oldByName.set(bones[i]!.name, bones[i]!);
  const descs: BoneDesc[] = bones.map((b) => {
    const base: BoneDesc = {
      name: b.name,
      parent: b.parent === NO_PARENT ? null : bones[b.parent]!.name,
      length: b.length,
      bindLocal: b.bindLocal,
    };
    return b.parent === NO_PARENT ? { ...base, parentIndex: NO_PARENT } : base;
  });
  const rebuilt = createSkeleton(descs);

  // Compute remap based on names: for each old index, find its new index.
  if (indexRemap) {
    if (indexRemap.length < bones.length) {
      throw new Error('reparentBone: indexRemap too small');
    }
    const newNameToIdx = new Map<string, number>();
    for (let i = 0; i < rebuilt.bones.length; i++) newNameToIdx.set(rebuilt.bones[i]!.name, i);
    for (let i = 0; i < bones.length; i++) {
      indexRemap[i] = newNameToIdx.get(bones[i]!.name)!;
    }
  }

  // Copy runtime `local` from the old skeleton (preserve current pose).
  for (let i = 0; i < rebuilt.bones.length; i++) {
    const nb = rebuilt.bones[i]!;
    const old = oldByName.get(nb.name)!;
    mat3.copy(nb.local, old.local);
    nb.dirty = true;
  }
  solveFK(rebuilt, /*force*/ true);

  // Mutate the input skeleton in place.
  skeleton.bones = rebuilt.bones;
  skeleton.rootIndices = rebuilt.rootIndices;
}

/**
 * Mirror a bone subtree across an axis. `axis === 'x'` flips the X
 * component of every descendant's bindLocal translation and negates
 * rotation (the standard "left arm / right arm" duplicate).
 *
 * Returns the index of the new root of the mirrored subtree. Names are
 * generated by passing each old name through `renameFn` (e.g. swap "L_"
 * for "R_" prefixes).
 */
export function mirrorBone(
  skeleton: Skeleton,
  rootIndex: number,
  axis: 'x' | 'y',
  renameFn: (oldName: string) => string,
  newParentIndex: number = NO_PARENT,
): number {
  const bones = skeleton.bones;
  if (rootIndex < 0 || rootIndex >= bones.length) {
    throw new Error('mirrorBone: rootIndex out of range');
  }
  // Collect subtree in topo order.
  const subtree: number[] = [rootIndex];
  for (let i = rootIndex + 1; i < bones.length; i++) {
    if (subtree.includes(bones[i]!.parent)) subtree.push(i);
  }
  // Build descs for the duplicates.
  const descs: { name: string; parentIndex: number; length: number; bindLocal: Float32Array }[] = [];
  const newIndexOf = new Map<number, number>();
  for (let i = 0; i < subtree.length; i++) {
    const oldIdx = subtree[i]!;
    const old = bones[oldIdx]!;
    const newName = renameFn(old.name);
    const newLocal = new Float32Array(6);
    for (let k = 0; k < 6; k++) newLocal[k] = old.bindLocal[k]!;
    if (axis === 'x') {
      // Mirror translation X and rotation sign.
      newLocal[4] = -newLocal[4]!;
      // Negate the off-diagonal elements to flip rotation.
      newLocal[1] = -newLocal[1]!;
      newLocal[2] = -newLocal[2]!;
    } else {
      newLocal[5] = -newLocal[5]!;
      newLocal[1] = -newLocal[1]!;
      newLocal[2] = -newLocal[2]!;
    }
    const parentInputIdx = old.parent === NO_PARENT || !newIndexOf.has(old.parent)
      ? newParentIndex
      : newIndexOf.get(old.parent)!;
    descs.push({ name: newName, parentIndex: parentInputIdx, length: old.length, bindLocal: newLocal });
    newIndexOf.set(oldIdx, -1); // placeholder, fixed below
  }
  // Append duplicates one by one using addBone so topo invariants hold.
  let firstNewIndex = -1;
  for (let i = 0; i < descs.length; i++) {
    const d = descs[i]!;
    const oldIdx = subtree[i]!;
    const idx = addBone(skeleton, {
      name: d.name,
      parentIndex: d.parentIndex,
      length: d.length,
      bindLocal: d.bindLocal,
    });
    newIndexOf.set(oldIdx, idx);
    if (i === 0) firstNewIndex = idx;
    // Fix subsequent descs that referenced the placeholder.
    for (let j = i + 1; j < descs.length; j++) {
      const future = descs[j]!;
      if (future.parentIndex === -1 && bones[subtree[j]!]!.parent === oldIdx) {
        future.parentIndex = idx;
      }
    }
  }
  resetToBindPose(skeleton);
  return firstNewIndex;
}

/**
 * Hit-test bones against a world-space point. Returns the bone index whose
 * line segment (origin -> tip) is closest to `(px, py)` within `threshold`
 * world units, or `-1` if nothing is within range.
 *
 * Picking strategy: shortest perpendicular distance from the point to the
 * bone segment. Ties broken by deepest (highest-index) bone — UX
 * convention so child bones are easier to grab than parents.
 */
export function hitTest(
  skeleton: Skeleton,
  px: number,
  py: number,
  threshold: number,
): number {
  const bones = skeleton.bones;
  let best = -1;
  let bestDist = threshold;
  const out = new Float32Array(2);
  for (let i = 0; i < bones.length; i++) {
    const b = bones[i]!;
    if (b.length <= 0) {
      // Zero-length bone — distance to its origin.
      const dx = px - b.world[4]!;
      const dy = py - b.world[5]!;
      const d = Math.hypot(dx, dy);
      if (d <= bestDist) {
        bestDist = d;
        best = i;
      }
      continue;
    }
    const ox = b.world[4]!;
    const oy = b.world[5]!;
    mat3.transformPoint(out, b.world, b.length, 0);
    const tx = out[0]!;
    const ty = out[1]!;
    const d = distancePointToSegment(px, py, ox, oy, tx, ty);
    if (d <= bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

function distancePointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
