/**
 * Skinning math used by the WebGPU scene builder + playback unit tests.
 *
 * - Document-direct types from `@s2d/document`; no runtime dependency.
 * - Matrix layout: column-major 3x3 stored as a 9-number flat array
 *   ([0..2]=col0, [3..5]=col1, [6..8]=col2); equivalent to mat3 in mmp.
 * - `BoneSample` for animation overrides; `AnimationSample` for the per-bone
 *   map keyed by bone id.
 *
 * The old Canvas-2D path is gone; only the math primitives + the animation
 * sampler remain. The scene builder calls these on the CPU once per frame
 * and uploads the resulting bone matrices to the renderer's bone texture.
 */

import type {
  AnimationDoc,
  BoneDoc,
  CollectionDoc,
  Id,
  IkConstraintDoc,
  KeyframeDoc,
  TrackDoc,
  VertexWeights,
} from '@s2d/document';
import {
  evalPrecomputed,
  precomputeBezier,
  type BezierCoefficients,
} from '@s2d/animation';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Flat 9-number 3x3 column-major matrix. */
export type Mat3 = ArrayLike<number>;
type MutMat3 = number[] | Float32Array;

/** Per-bone TRS overrides sampled from an animation. */
export interface BoneSample {
  translate?: { x?: number; y?: number };
  rotation?: number;
  scale?: { x?: number; y?: number };
}

export type AnimationSample = Map<Id, BoneSample>;

// ---------------------------------------------------------------------------
// Mat3 helpers
// ---------------------------------------------------------------------------

export function mat3Identity(): MutMat3 {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

export function mat3FromTRS(
  out: MutMat3,
  tx: number,
  ty: number,
  angle: number,
  sx: number,
  sy: number,
): MutMat3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  out[0] = c * sx;
  out[1] = s * sx;
  out[2] = 0;
  out[3] = 0 - s * sy;
  out[4] = c * sy;
  out[5] = 0;
  out[6] = tx;
  out[7] = ty;
  out[8] = 1;
  return out;
}

export function mat3Multiply(out: MutMat3, a: Mat3, b: Mat3): MutMat3 {
  const a00 = a[0] as number;
  const a01 = a[1] as number;
  const a02 = a[2] as number;
  const a10 = a[3] as number;
  const a11 = a[4] as number;
  const a12 = a[5] as number;
  const a20 = a[6] as number;
  const a21 = a[7] as number;
  const a22 = a[8] as number;
  const b00 = b[0] as number;
  const b01 = b[1] as number;
  const b02 = b[2] as number;
  const b10 = b[3] as number;
  const b11 = b[4] as number;
  const b12 = b[5] as number;
  const b20 = b[6] as number;
  const b21 = b[7] as number;
  const b22 = b[8] as number;
  out[0] = b00 * a00 + b01 * a10 + b02 * a20;
  out[1] = b00 * a01 + b01 * a11 + b02 * a21;
  out[2] = b00 * a02 + b01 * a12 + b02 * a22;
  out[3] = b10 * a00 + b11 * a10 + b12 * a20;
  out[4] = b10 * a01 + b11 * a11 + b12 * a21;
  out[5] = b10 * a02 + b11 * a12 + b12 * a22;
  out[6] = b20 * a00 + b21 * a10 + b22 * a20;
  out[7] = b20 * a01 + b21 * a11 + b22 * a21;
  out[8] = b20 * a02 + b21 * a12 + b22 * a22;
  return out;
}

export function mat3Invert(out: MutMat3, a: Mat3): MutMat3 {
  const a00 = a[0] as number;
  const a01 = a[1] as number;
  const a02 = a[2] as number;
  const a10 = a[3] as number;
  const a11 = a[4] as number;
  const a12 = a[5] as number;
  const a20 = a[6] as number;
  const a21 = a[7] as number;
  const a22 = a[8] as number;
  const b01 = a22 * a11 - a12 * a21;
  const b11 = -a22 * a10 + a12 * a20;
  const b21 = a21 * a10 - a11 * a20;
  let det = a00 * b01 + a01 * b11 + a02 * b21;
  if (det === 0) {
    out[0] = 1; out[1] = 0; out[2] = 0;
    out[3] = 0; out[4] = 1; out[5] = 0;
    out[6] = 0; out[7] = 0; out[8] = 1;
    return out;
  }
  det = 1 / det;
  out[0] = b01 * det;
  out[1] = (-a22 * a01 + a02 * a21) * det;
  out[2] = (a12 * a01 - a02 * a11) * det;
  out[3] = b11 * det;
  out[4] = (a22 * a00 - a02 * a20) * det;
  out[5] = (-a12 * a00 + a02 * a10) * det;
  out[6] = b21 * det;
  out[7] = (-a21 * a00 + a01 * a20) * det;
  out[8] = (a11 * a00 - a01 * a10) * det;
  return out;
}

export function mat3TransformPoint(
  out: { 0: number; 1: number },
  x: number,
  y: number,
  m: Mat3,
): void {
  out[0] = (m[0] as number) * x + (m[3] as number) * y + (m[6] as number);
  out[1] = (m[1] as number) * x + (m[4] as number) * y + (m[7] as number);
}

// ---------------------------------------------------------------------------
// Skeleton snapshot
// ---------------------------------------------------------------------------

export interface BoneSnapshot {
  id: Id;
  parentId: Id | null;
  bindTx: number;
  bindTy: number;
  bindRot: number;
  bindSx: number;
  bindSy: number;
  /** Bone segment length along its local +X axis. Used by IK solvers. */
  length: number;
}

/**
 * Two-level identity cache: outer key is the `allBones` record (changes on any
 * bone edit thanks to Immer copy-on-write at the top level), inner key is the
 * specific `CollectionDoc` (changes only when this collection's own slot /
 * bone list mutates). Both are WeakMap so entries GC with their owning docs —
 * no manual eviction needed.
 *
 * This caching is THE perf win that lets us call `buildCollectionBones` once
 * per visible collection per frame without re-walking the skeleton tree and
 * re-allocating a Set, multiple temp arrays, and a recursive closure every
 * call.
 */
const _bonesSnapshotCache = new WeakMap<
  Record<Id, BoneDoc>,
  WeakMap<CollectionDoc, BoneSnapshot[]>
>();

export function buildCollectionBones(
  collection: CollectionDoc,
  allBones: Record<Id, BoneDoc>,
): BoneSnapshot[] {
  let inner = _bonesSnapshotCache.get(allBones);
  if (inner) {
    const cached = inner.get(collection);
    if (cached) return cached;
  } else {
    inner = new WeakMap<CollectionDoc, BoneSnapshot[]>();
    _bonesSnapshotCache.set(allBones, inner);
  }
  const result = _buildCollectionBonesUncached(collection, allBones);
  inner.set(collection, result);
  return result;
}

function _buildCollectionBonesUncached(
  collection: CollectionDoc,
  allBones: Record<Id, BoneDoc>,
): BoneSnapshot[] {
  const out: BoneSnapshot[] = [];
  const seen = new Set<Id>();
  const owned: BoneDoc[] = [];
  for (const id in allBones) {
    const b = allBones[id];
    if (b && b.collectionId === collection.id) owned.push(b);
  }
  const ownedSet = new Set(owned.map((b) => b.id));
  const roots: BoneDoc[] = [];
  const seedIds = new Set<Id>(collection.rootBoneIds);
  for (const b of owned) {
    if (seedIds.has(b.id) || b.parentId === null || !ownedSet.has(b.parentId)) {
      roots.push(b);
    }
  }
  const walk = (bone: BoneDoc): void => {
    if (seen.has(bone.id)) return;
    seen.add(bone.id);
    const parentId = bone.parentId !== null && ownedSet.has(bone.parentId) ? bone.parentId : null;
    out.push({
      id: bone.id,
      parentId,
      bindTx: bone.bind.position[0] ?? 0,
      bindTy: bone.bind.position[1] ?? 0,
      bindRot: bone.bind.rotation,
      bindSx: bone.bind.scale[0] ?? 1,
      bindSy: bone.bind.scale[1] ?? 1,
      length: bone.length ?? 0,
    });
    for (const child of owned) {
      if (child.parentId === bone.id) walk(child);
    }
  };
  for (const r of roots) walk(r);
  for (const b of owned) {
    if (!seen.has(b.id)) {
      seen.add(b.id);
      out.push({
        id: b.id,
        parentId: null,
        bindTx: b.bind.position[0] ?? 0,
        bindTy: b.bind.position[1] ?? 0,
        bindRot: b.bind.rotation,
        bindSx: b.bind.scale[0] ?? 1,
        bindSy: b.bind.scale[1] ?? 1,
        length: b.length ?? 0,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// FK + bind inverse
// ---------------------------------------------------------------------------

export function computeBoneWorldMatrices(
  collection: CollectionDoc,
  bones: readonly BoneSnapshot[],
  animationSample?: AnimationSample | undefined,
): Map<Id, MutMat3> {
  const world = new Map<Id, MutMat3>();
  const originX = collection.origin?.x ?? 0;
  const originY = collection.origin?.y ?? 0;
  const local: MutMat3 = mat3Identity();
  for (const b of bones) {
    let tx = b.bindTx;
    let ty = b.bindTy;
    let rot = b.bindRot;
    let sx = b.bindSx;
    let sy = b.bindSy;
    const sample = animationSample?.get(b.id);
    if (sample !== undefined) {
      if (sample.translate !== undefined) {
        if (sample.translate.x !== undefined) tx = sample.translate.x;
        if (sample.translate.y !== undefined) ty = sample.translate.y;
      }
      if (sample.rotation !== undefined) rot = sample.rotation;
      if (sample.scale !== undefined) {
        if (sample.scale.x !== undefined) sx = sample.scale.x;
        if (sample.scale.y !== undefined) sy = sample.scale.y;
      }
    }
    mat3FromTRS(local, tx, ty, rot, sx, sy);
    const parentWorld = b.parentId !== null ? world.get(b.parentId) : undefined;
    const out: MutMat3 = mat3Identity();
    if (parentWorld !== undefined) {
      mat3Multiply(out, parentWorld, local);
    } else {
      const originMat = mat3Identity();
      originMat[6] = originX;
      originMat[7] = originY;
      mat3Multiply(out, originMat, local);
    }
    world.set(b.id, out);
  }
  return world;
}

export function computeBindInverses(
  collection: CollectionDoc,
  bones: readonly BoneSnapshot[],
): Map<Id, MutMat3> {
  const bind = computeBoneWorldMatrices(collection, bones, undefined);
  const out = new Map<Id, MutMat3>();
  for (const [id, m] of bind) {
    const inv = mat3Identity();
    mat3Invert(inv, m);
    out.set(id, inv);
  }
  return out;
}

// ---------------------------------------------------------------------------
// IK constraint application (post-FK preview pose)
// ---------------------------------------------------------------------------

/**
 * Two-bone analytic IK using the law of cosines.
 *
 * Mirrors `@s2d/skeleton/src/ik.ts:solveTwoBone` but operates against the
 * editor's `Map<Id, Mat3>` representation and the per-frame `AnimationSample`
 * scratch. Writes the resolved local rotations back into the sample; the
 * caller then re-runs FK so descendants of the chain stay in sync.
 *
 * Returns true if it applied a solve (used by [[solveCollectionPose]] to
 * decide whether the cheap pure-FK path is still safe). Returns false when
 * the chain isn't a length-2 pair of parent→child, or any required matrix
 * is missing.
 */
function applyTwoBoneConstraint(
  chain: readonly Id[],
  targetX: number,
  targetY: number,
  poleX: number | undefined,
  poleY: number | undefined,
  mix: number,
  bones: readonly BoneSnapshot[],
  worldMats: Map<Id, MutMat3>,
  sample: AnimationSample,
): boolean {
  if (chain.length !== 2) return false;
  const parentId = chain[0]!;
  const childId = chain[1]!;
  const parentSnap = bones.find((b) => b.id === parentId);
  const childSnap = bones.find((b) => b.id === childId);
  if (!parentSnap || !childSnap) return false;
  if (childSnap.parentId !== parentId) return false;

  // The "parent of the chain root" — its world is the anchor for the IK.
  const anchorWorld = parentSnap.parentId !== null
    ? worldMats.get(parentSnap.parentId)
    : undefined;
  let anchorAngle = 0;
  let anchorX = 0;
  let anchorY = 0;
  if (anchorWorld !== undefined) {
    anchorAngle = Math.atan2(anchorWorld[1] as number, anchorWorld[0] as number);
    anchorX = anchorWorld[6] as number;
    anchorY = anchorWorld[7] as number;
  }

  const parentWorld = worldMats.get(parentId);
  const childWorld = worldMats.get(childId);
  if (parentWorld === undefined || childWorld === undefined) return false;

  // Chain segment lengths:
  //   L1 = parent-to-child distance in world (= parent bone's reach to its
  //        next joint; for typical rigs equals parentSnap.length but we use
  //        the actual world distance so non-default rigs still solve)
  //   L2 = child bone's length along its own +X axis (= distance from
  //        child's joint to the end-effector tip)
  const px = parentWorld[6] as number;
  const py = parentWorld[7] as number;
  const cx = childWorld[6] as number;
  const cy = childWorld[7] as number;
  const L1raw = Math.hypot(cx - px, cy - py);
  const L1 = L1raw > 0 ? L1raw : parentSnap.length;
  const L2 = childSnap.length;
  if (L1 <= 0 || L2 <= 0) return false;

  // Vector from chain root to target.
  let dx = targetX - px;
  let dy = targetY - py;
  const distRaw = Math.hypot(dx, dy);
  const minReach = Math.abs(L1 - L2);
  const maxReach = L1 + L2;
  const clampedDist = Math.max(minReach, Math.min(maxReach, distRaw));
  if (distRaw < 1e-9) {
    dx = 1;
    dy = 0;
  }
  const baseAngle = Math.atan2(dy, dx);
  const cosA = (L1 * L1 + clampedDist * clampedDist - L2 * L2) / (2 * L1 * clampedDist);
  const a = Math.acos(Math.max(-1, Math.min(1, cosA)));
  const cosB = (L1 * L1 + L2 * L2 - clampedDist * clampedDist) / (2 * L1 * L2);
  const b = Math.acos(Math.max(-1, Math.min(1, cosB)));

  // Pole hint picks bend direction; default sign matches the skeleton
  // package's analytic solve (chain bends CCW from the straight line).
  let bendSign = 1;
  if (poleX !== undefined && poleY !== undefined) {
    const cross = dx * (poleY - py) - dy * (poleX - px);
    if (cross > 0) bendSign = -1;
  }

  const parentWorldAngleIK = baseAngle - bendSign * a;
  const childWorldAngleIK = parentWorldAngleIK + bendSign * (Math.PI - b);

  // Convert each IK-target world angle to a LOCAL angle by subtracting the
  // parent's world angle. For chain root the parent is `anchorAngle`; for
  // the chain child the parent is the chain root, whose new world angle is
  // `parentWorldAngleIK`.
  const parentLocalIK = parentWorldAngleIK - anchorAngle;
  const childLocalIK = childWorldAngleIK - parentWorldAngleIK;

  // Current FK locals — read from sample (if present) else fall back to
  // bind rotation. Mix blends between FK and IK so the constraint can be
  // softened.
  const sampleParent = sample.get(parentId);
  const fkParent = sampleParent?.rotation ?? parentSnap.bindRot;
  const sampleChild = sample.get(childId);
  const fkChild = sampleChild?.rotation ?? childSnap.bindRot;

  const m = Math.max(0, Math.min(1, mix));
  const newParent = fkParent + (parentLocalIK - fkParent) * m;
  const newChild = fkChild + (childLocalIK - fkChild) * m;

  // Write back into the sample so the subsequent FK pass picks them up.
  setSampleRotation(sample, parentId, newParent);
  setSampleRotation(sample, childId, newChild);
  return true;
}

function setSampleRotation(sample: AnimationSample, boneId: Id, rotation: number): void {
  let s = sample.get(boneId);
  if (s === undefined) {
    s = {};
    sample.set(boneId, s);
  }
  s.rotation = rotation;
}

// ---------------------------------------------------------------------------
// FABRIK for chains of length ≥ 3
// ---------------------------------------------------------------------------

/**
 * Module-level scratch buffers for FABRIK. Grown geometrically so each
 * call's chain length finds enough room without per-frame allocation.
 * Mirrors `@s2d/skeleton/src/ik.ts`'s pattern.
 */
let _fabrikPositions: Float32Array = new Float32Array(0);
let _fabrikLengths: Float32Array = new Float32Array(0);

function ensureFloat32(buf: Float32Array, size: number): Float32Array {
  if (buf.length >= size) return buf;
  let next = buf.length === 0 ? 8 : buf.length;
  while (next < size) next *= 2;
  return new Float32Array(next);
}

/**
 * FABRIK (Forward And Backward Reaching IK) for chains of length ≥ 3.
 *
 * Joint layout: `positions[i*2..+1]` is the world position of chain bone `i`'s
 * origin for `i = 0..m-1`; `positions[m*2..+1]` is the end-effector tip
 * (= last bone's origin + its length along its world +X). Segment `i`
 * (connecting joint `i` to joint `i+1`) has length `lengths[i]`, seeded from
 * the live rig so animated translations are respected.
 *
 * The chain must be a contiguous parent→child sequence — non-contiguous
 * chains (e.g. crossing collection boundaries or with re-parented bones in
 * the middle) are silently rejected.
 *
 * Returns true if a solve was applied. Mix is applied as
 * `local = lerp(fkLocal, ikLocal, mix)` once joint positions are converted
 * back to local rotations.
 */
function applyFabrikConstraint(
  chain: readonly Id[],
  targetX: number,
  targetY: number,
  mix: number,
  iterations: number,
  tolerance: number,
  bones: readonly BoneSnapshot[],
  worldMats: Map<Id, MutMat3>,
  sample: AnimationSample,
): boolean {
  const m = chain.length;
  if (m < 3) return false;

  // Resolve each chain bone's snapshot in chain order; abort if any are
  // missing or the parent-child contiguity is broken.
  const chainSnaps: BoneSnapshot[] = new Array(m);
  for (let i = 0; i < m; i++) {
    const id = chain[i]!;
    const snap = bones.find((b) => b.id === id);
    if (snap === undefined) return false;
    if (i > 0 && snap.parentId !== chain[i - 1]) return false;
    chainSnaps[i] = snap;
  }

  // Anchor: world of chain root's parent (or identity if it's a root).
  const rootSnap = chainSnaps[0]!;
  const anchorWorld = rootSnap.parentId !== null
    ? worldMats.get(rootSnap.parentId)
    : undefined;
  const anchorAngle = anchorWorld !== undefined
    ? Math.atan2(anchorWorld[1] as number, anchorWorld[0] as number)
    : 0;

  // Acquire scratch sized for this chain.
  _fabrikPositions = ensureFloat32(_fabrikPositions, (m + 1) * 2);
  _fabrikLengths = ensureFloat32(_fabrikLengths, m);
  const positions = _fabrikPositions;
  const lengths = _fabrikLengths;

  // Seed joint positions from current FK world matrices. Segment i length
  // is distance from chain[i].world to chain[i+1].world for i < m-1, and
  // the last bone's `length` for i = m-1 (tip beyond chain[m-1]'s origin).
  for (let i = 0; i < m; i++) {
    const w = worldMats.get(chainSnaps[i]!.id);
    if (w === undefined) return false;
    positions[i * 2] = w[6] as number;
    positions[i * 2 + 1] = w[7] as number;
  }
  for (let i = 0; i < m - 1; i++) {
    const x0 = positions[i * 2]!;
    const y0 = positions[i * 2 + 1]!;
    const x1 = positions[(i + 1) * 2]!;
    const y1 = positions[(i + 1) * 2 + 1]!;
    const d = Math.hypot(x1 - x0, y1 - y0);
    lengths[i] = d > 0 ? d : (chainSnaps[i]!.length || 0);
  }
  lengths[m - 1] = chainSnaps[m - 1]!.length;

  // Tip: last bone's origin + length along its world +X.
  const lastWorld = worldMats.get(chainSnaps[m - 1]!.id)!;
  const lastA = lastWorld[0] as number;
  const lastB = lastWorld[1] as number;
  const lastX = lastWorld[6] as number;
  const lastY = lastWorld[7] as number;
  positions[m * 2] = lastX + lastA * (chainSnaps[m - 1]!.length || 0);
  positions[m * 2 + 1] = lastY + lastB * (chainSnaps[m - 1]!.length || 0);

  // Bail if any segment has zero length — solver would divide by zero.
  let totalLen = 0;
  for (let i = 0; i < m; i++) {
    const li = lengths[i]!;
    if (li <= 0) return false;
    totalLen += li;
  }

  const rootX = positions[0]!;
  const rootY = positions[1]!;
  const dRoot = Math.hypot(targetX - rootX, targetY - rootY);

  if (dRoot > totalLen) {
    // Out of reach — fully stretch toward the target along the straight
    // line from the root. Skips the iteration loop entirely.
    const inv = dRoot > 0 ? 1 / dRoot : 0;
    const ux = (targetX - rootX) * inv;
    const uy = (targetY - rootY) * inv;
    let cx = rootX;
    let cy = rootY;
    for (let i = 0; i < m; i++) {
      cx += ux * lengths[i]!;
      cy += uy * lengths[i]!;
      positions[(i + 1) * 2] = cx;
      positions[(i + 1) * 2 + 1] = cy;
    }
  } else {
    // Standard FABRIK iterations.
    const maxIter = Math.max(1, iterations);
    for (let iter = 0; iter < maxIter; iter++) {
      // -- Backward: pin tip to target, walk toward root --
      positions[m * 2] = targetX;
      positions[m * 2 + 1] = targetY;
      for (let i = m - 1; i >= 0; i--) {
        const nx = positions[(i + 1) * 2]!;
        const ny = positions[(i + 1) * 2 + 1]!;
        const cx = positions[i * 2]!;
        const cy = positions[i * 2 + 1]!;
        const ex = cx - nx;
        const ey = cy - ny;
        const d = Math.hypot(ex, ey);
        const k = d > 1e-12 ? lengths[i]! / d : 0;
        positions[i * 2] = nx + ex * k;
        positions[i * 2 + 1] = ny + ey * k;
      }
      // -- Forward: pin root, walk back toward tip --
      positions[0] = rootX;
      positions[1] = rootY;
      for (let i = 0; i < m; i++) {
        const cx = positions[i * 2]!;
        const cy = positions[i * 2 + 1]!;
        const nx = positions[(i + 1) * 2]!;
        const ny = positions[(i + 1) * 2 + 1]!;
        const ex = nx - cx;
        const ey = ny - cy;
        const d = Math.hypot(ex, ey);
        const k = d > 1e-12 ? lengths[i]! / d : 0;
        positions[(i + 1) * 2] = cx + ex * k;
        positions[(i + 1) * 2 + 1] = cy + ey * k;
      }
      // Convergence: tip within tolerance of target.
      const tipX = positions[m * 2]!;
      const tipY = positions[m * 2 + 1]!;
      if (Math.hypot(tipX - targetX, tipY - targetY) <= tolerance) break;
    }
  }

  // Convert joint positions back to per-bone local rotations and blend
  // with FK. Walk root→tip; each bone's parent world angle is the previous
  // chain bone's NEW world angle (or anchorAngle for chain[0]).
  let parentWorldAngle = anchorAngle;
  const mixClamp = Math.max(0, Math.min(1, mix));
  for (let i = 0; i < m; i++) {
    const ax = positions[i * 2]!;
    const ay = positions[i * 2 + 1]!;
    const bx = positions[(i + 1) * 2]!;
    const by = positions[(i + 1) * 2 + 1]!;
    const ikWorldAngle = Math.atan2(by - ay, bx - ax);
    const ikLocal = ikWorldAngle - parentWorldAngle;
    const snap = chainSnaps[i]!;
    const fkLocal = sample.get(snap.id)?.rotation ?? snap.bindRot;
    // Shortest-arc lerp to avoid 359°→1° wrap glitches.
    let delta = ikLocal - fkLocal;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    setSampleRotation(sample, snap.id, fkLocal + delta * mixClamp);
    parentWorldAngle = ikWorldAngle;
  }
  return true;
}

/** Test-only scratch reset. */
export function _resetIkScratchForTests(): void {
  _fabrikPositions = new Float32Array(0);
  _fabrikLengths = new Float32Array(0);
}

/**
 * Compute world matrices with IK constraints applied after FK.
 *
 * Two-pass: first FK provides anchor/target positions; per-constraint we
 * solve the chain — 2-bone analytic for `chain.length === 2`, FABRIK for
 * `chain.length >= 3` — and write resolved local rotations back into the
 * sample. The second FK pass re-evaluates with those rotations so
 * descendants of the chain track the new pose.
 *
 * Constraints whose target or chain bones aren't in this collection are
 * silently skipped, so a global `ikConstraints` map can be passed without
 * filtering at the call site.
 */
export function solveCollectionPose(
  collection: CollectionDoc,
  bones: readonly BoneSnapshot[],
  sample: AnimationSample | undefined,
  constraints: readonly IkConstraintDoc[],
): Map<Id, MutMat3> {
  if (constraints.length === 0) {
    return computeBoneWorldMatrices(collection, bones, sample);
  }

  // Build a lookup of bones present in this collection so we can filter
  // constraints cheaply without a containment test on every chain element.
  const present = new Set<Id>();
  for (const b of bones) present.add(b.id);

  // Filter to constraints whose target + every chain bone live in this
  // collection. A constraint that mixes bones across collections doesn't
  // apply here.
  const applicable: IkConstraintDoc[] = [];
  for (const c of constraints) {
    if (!present.has(c.targetBoneId)) continue;
    let ok = true;
    for (const id of c.chain) {
      if (!present.has(id)) {
        ok = false;
        break;
      }
    }
    if (ok) applicable.push(c);
  }
  if (applicable.length === 0) {
    return computeBoneWorldMatrices(collection, bones, sample);
  }

  // First FK pass — gives us target/anchor positions.
  const m0 = computeBoneWorldMatrices(collection, bones, sample);

  // We need a sample we can mutate. The caller's sample is the per-frame
  // scratch from `sampleAnimationForBones`; mutating it is safe because the
  // sceneBuilder discards the reference after this call.
  const writable = sample ?? new Map<Id, BoneSample>();

  for (const c of applicable) {
    const targetWorld = m0.get(c.targetBoneId);
    if (targetWorld === undefined) continue;
    const tx = targetWorld[6] as number;
    const ty = targetWorld[7] as number;
    let poleX: number | undefined;
    let poleY: number | undefined;
    if (c.poleBoneId !== undefined) {
      const p = m0.get(c.poleBoneId);
      if (p !== undefined) {
        poleX = p[6] as number;
        poleY = p[7] as number;
      }
    }
    if (c.chain.length === 2) {
      applyTwoBoneConstraint(c.chain, tx, ty, poleX, poleY, c.mix, bones, m0, writable);
    } else if (c.chain.length >= 3) {
      applyFabrikConstraint(
        c.chain,
        tx,
        ty,
        c.mix,
        c.iterations,
        c.tolerance ?? 1e-3,
        bones,
        m0,
        writable,
      );
    }
    // chain.length < 2 → not a real IK chain; silently skip.
  }

  // Second FK pass picks up the new rotations from `writable` and produces
  // the final pose with descendants in their correct places.
  return computeBoneWorldMatrices(collection, bones, writable);
}

// ---------------------------------------------------------------------------
// Vertex deformation (CPU — used by tests only)
// ---------------------------------------------------------------------------

export function deformVertex(
  vx: number,
  vy: number,
  weights: VertexWeights,
  boneWorldMats: Map<Id, Mat3>,
  bindInverse: Map<Id, Mat3>,
): [number, number] {
  let outX = 0;
  let outY = 0;
  let totalWeight = 0;
  const boneIds = weights.boneIds;
  const ws = weights.weights;
  const n = boneIds.length;
  const skin: number[] = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  for (let i = 0; i < n; i++) {
    const bId = boneIds[i];
    const w = ws[i];
    if (bId === undefined || w === undefined || w === 0) continue;
    const W = boneWorldMats.get(bId);
    const Binv = bindInverse.get(bId);
    if (W === undefined || Binv === undefined) continue;
    mat3Multiply(skin, W, Binv);
    const px = (skin[0] as number) * vx + (skin[3] as number) * vy + (skin[6] as number);
    const py = (skin[1] as number) * vx + (skin[4] as number) * vy + (skin[7] as number);
    outX += px * w;
    outY += py * w;
    totalWeight += w;
  }
  if (totalWeight === 0) return [vx, vy];
  if (totalWeight !== 1) {
    outX /= totalWeight;
    outY /= totalWeight;
  }
  return [outX, outY];
}

// ---------------------------------------------------------------------------
// Animation sampler
// ---------------------------------------------------------------------------

/**
 * Module-level scratch reused across sampler calls. Two-tiered:
 *   - `_sampleScratchOut` is the returned Map; we `.clear()` it on each call.
 *     The caller is expected to consume the result synchronously (sceneBuilder
 *     does — it feeds the sample straight into `computeBoneWorldMatrices`
 *     then drops the reference). DO NOT retain references across `await`
 *     boundaries or sample calls.
 *   - `_sampleScratchKeys` is a typed scratch array for the per-track
 *     keyframe lookup; length reset to 0, slots overwritten in place.
 *
 * Eliminates ~3 allocations per (animation, track) per frame: the Map, the
 * keys array, and the BoneSample object (this one is unavoidable per
 * (anim, bone) but we share the Map slot when the same bone has multiple
 * tracks like translate + rotate + scale).
 */
const _sampleScratchOut: AnimationSample = new Map();
const _sampleScratchKeys: KeyframeDoc[] = [];

/**
 * Precomputed Bezier coefficients per (animation, segment-start keyframe).
 * Outer WeakMap is keyed by AnimationDoc identity, so any Immer-copy mutation
 * to the animation transparently invalidates every entry — coarse but correct.
 * Inner Map keys on the *outgoing* keyframe id (k0): in a time-sorted track,
 * each keyframe is the start of at most one segment.
 */
const _bezierCoefCache = new WeakMap<AnimationDoc, Map<Id, BezierCoefficients>>();

function getBezierCoef(
  animation: AnimationDoc,
  k0Id: Id,
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
): BezierCoefficients {
  let inner = _bezierCoefCache.get(animation);
  if (inner !== undefined) {
    const cached = inner.get(k0Id);
    if (cached !== undefined) return cached;
  } else {
    inner = new Map<Id, BezierCoefficients>();
    _bezierCoefCache.set(animation, inner);
  }
  const coef = precomputeBezier(p1x, p1y, p2x, p2y);
  inner.set(k0Id, coef);
  return coef;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function sampleAnimationForBones(
  animation: AnimationDoc,
  time: number,
): AnimationSample {
  const out = _sampleScratchOut;
  out.clear();
  const tracks = animation.tracks;
  for (const trackId in tracks) {
    const track = tracks[trackId] as TrackDoc | undefined;
    if (!track || track.target.kind !== 'bone') continue;
    const boneId = track.target.boneId;
    const property = track.target.property;

    // Reuse the keys scratch — length=0 wipes content view, slots are
    // overwritten by index. `track.keyframeIds` is maintained sorted by
    // time on every mutation (see commands/keyframes.ts:sortKeyframeIds),
    // so we DO NOT sort here.
    const keyframeIds = track.keyframeIds;
    const keyframes = animation.keyframes;
    const keys = _sampleScratchKeys;
    let n = 0;
    for (let i = 0; i < keyframeIds.length; i++) {
      const kid = keyframeIds[i] as string | undefined;
      if (kid === undefined) continue;
      const k = keyframes[kid];
      if (k !== undefined) {
        keys[n++] = k;
      }
    }
    if (n === 0) continue;

    // Find the active segment via binary search on time (track.keyframeIds
    // is sorted by time, so the materialized `keys` is too).
    let k0: KeyframeDoc;
    let k1: KeyframeDoc | undefined;
    const firstKey = keys[0]!;
    const lastKey = keys[n - 1]!;
    if (time <= firstKey.time) {
      // Hold first.
      k0 = firstKey;
    } else if (time >= lastKey.time) {
      // Hold last.
      k0 = lastKey;
    } else {
      // Binary search: find largest i with keys[i].time <= time.
      let lo = 0;
      let hi = n - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (keys[mid]!.time <= time) lo = mid;
        else hi = mid;
      }
      k0 = keys[lo]!;
      k1 = keys[lo + 1];
    }

    let value: number;
    const v0 = numericValue(k0.value);
    if (k1 === undefined) {
      value = v0;
    } else {
      const v1 = numericValue(k1.value);
      const span = k1.time - k0.time;
      let alpha = span > 0 ? (time - k0.time) / span : 0;
      if (alpha < 0) alpha = 0;
      else if (alpha > 1) alpha = 1;
      if (k0.interpolation === 'stepped') {
        alpha = 0;
      } else if (
        k0.interpolation === 'bezier' &&
        k0.outTangent !== undefined &&
        k1.inTangent !== undefined
      ) {
        // Bezier convention matches packages/timeline/src/curve-render.ts
        // `sampleBezierSegment` so what plays back equals what the curve
        // editor draws:
        //   P1 = (clamp01(outTangent.dt), outTangent.dv)
        //   P2 = (1 - clamp01(inTangent.dt), 1 + inTangent.dv)
        const outT = k0.outTangent;
        const inT = k1.inTangent;
        const p1x = clamp01(outT.dt);
        const p1y = outT.dv;
        const p2x = 1 - clamp01(inT.dt);
        const p2y = 1 + inT.dv;
        const coef = getBezierCoef(animation, k0.id, p1x, p1y, p2x, p2y);
        alpha = evalPrecomputed(coef, alpha);
      }
      value = v0 + (v1 - v0) * alpha;
    }
    let sample = out.get(boneId);
    if (sample === undefined) {
      sample = {};
      out.set(boneId, sample);
    }
    applyProperty(sample, property, value);
  }
  return out;
}

function numericValue(v: KeyframeDoc['value']): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (Array.isArray(v)) return typeof v[0] === 'number' ? v[0] : 0;
  return 0;
}

function applyProperty(
  sample: BoneSample,
  property:
    | 'translateX'
    | 'translateY'
    | 'rotate'
    | 'scaleX'
    | 'scaleY'
    | 'shearX'
    | 'shearY',
  value: number,
): void {
  switch (property) {
    case 'translateX': {
      const t = sample.translate ?? {};
      t.x = value;
      sample.translate = t;
      break;
    }
    case 'translateY': {
      const t = sample.translate ?? {};
      t.y = value;
      sample.translate = t;
      break;
    }
    case 'rotate':
      sample.rotation = value;
      break;
    case 'scaleX': {
      const s = sample.scale ?? {};
      s.x = value;
      sample.scale = s;
      break;
    }
    case 'scaleY': {
      const s = sample.scale ?? {};
      s.y = value;
      sample.scale = s;
      break;
    }
    case 'shearX':
    case 'shearY':
      break;
  }
}
