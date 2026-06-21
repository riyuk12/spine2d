/**
 * ik-fabrik-adapter — bridges the document's bone hierarchy with the
 * runtime `Skeleton` shape consumed by `@s2d/skeleton`'s FABRIK solver.
 *
 * Why an adapter? `IkTool` used to run a per-iteration CCD pass that
 * rebuilt every bone's world frame after every joint update — O(n^2)
 * per outer iteration. FABRIK is a one-shot two-pass algorithm, but it
 * expects a runtime `Skeleton` (Float32Array matrices, topological
 * indices). This module materialises that runtime view from the
 * document, runs the solver, and copies the resulting local rotations
 * back as document commands in a single synchronous batch.
 *
 * The synthetic-root trick:
 *   The chain root's parent is treated by FABRIK as a fixed anchor.
 *   In the document the chain may begin at a non-root bone (e.g. a
 *   shoulder bone parented to a spine bone). We inject a synthetic
 *   index-0 bone whose `bindLocal` is the anchor's world frame, then
 *   the chain bones follow as indices 1..n. After FABRIK rewrites
 *   `bone.local` rotations, those rotations are exactly the document
 *   `bind.rotation` values we need to write back — because the document
 *   composes a bone's world frame as parent.world * (rotation +
 *   position from bind), which mirrors the runtime skeleton's
 *   parent.world * local layout.
 */

import { type Document, type DocumentStore, type Id, setBoneTransform } from '@s2d/document';
import { logBoneEdit } from './pose-log.js';
import {
  createSkeleton,
  type BoneDesc,
  type Skeleton,
} from '@s2d/skeleton';
import { computeBoneWorldFrames } from '../hit-test.js';

/**
 * Build a runtime `Skeleton` that represents the chain (and a synthetic
 * anchor) and return the indices that correspond to the chain bones in
 * `chainBoneIds` order.
 *
 * The returned skeleton has `n+1` bones — index 0 is the anchor,
 * indices 1..n are the chain bones in `chainBoneIds` order.
 */
export function buildRuntimeSkeletonFromChain(
  doc: Document,
  chainBoneIds: readonly Id[],
): { skeleton: Skeleton; chainIndices: number[] } {
  if (chainBoneIds.length === 0) {
    return { skeleton: createSkeleton([]), chainIndices: [] };
  }

  // Resolve the anchor's world frame: the parent of chain[0] in the
  // document, or the world origin if chain[0] is itself a root.
  const frames = computeBoneWorldFrames(doc);
  const rootBoneId = chainBoneIds[0]!;
  const rootBone = doc.skeleton.bones[rootBoneId];
  if (!rootBone) {
    return { skeleton: createSkeleton([]), chainIndices: [] };
  }

  let anchorX = 0;
  let anchorY = 0;
  let anchorRot = 0;
  if (rootBone.parentId !== null) {
    const parentFrame = frames.get(rootBone.parentId);
    if (parentFrame) {
      anchorX = parentFrame.ox;
      anchorY = parentFrame.oy;
      anchorRot = parentFrame.rotation;
    }
  }

  const descs: BoneDesc[] = [];

  // Synthetic anchor at index 0. We pack the anchor's world translation
  // + rotation directly into its bindLocal so that `solveFabrik`'s
  // implicit "chain root's parent.world == anchor" assumption holds
  // when we treat chain bone 0 as a child of the anchor.
  descs.push({
    name: '__ik_anchor__',
    length: 0,
    bindLocal: trsToMat3(anchorX, anchorY, anchorRot),
  });

  const chainIndices: number[] = [];
  for (let i = 0; i < chainBoneIds.length; i++) {
    const id = chainBoneIds[i]!;
    const bone = doc.skeleton.bones[id];
    if (!bone) {
      // Skip unknown ids — keep indices contiguous by aborting.
      return { skeleton: createSkeleton([]), chainIndices: [] };
    }
    const t = bone.bind;
    descs.push({
      name: `__ik_chain_${i}__`,
      parentIndex: descs.length - 1, // previous bone in the descs array
      length: bone.length,
      bindLocal: trsToMat3(t.position[0], t.position[1], t.rotation),
    });
    chainIndices.push(descs.length - 1);
  }

  const skeleton = createSkeleton(descs);
  return { skeleton, chainIndices };
}

/**
 * Read each chain bone's resolved local rotation back from the runtime
 * skeleton and dispatch a `setBoneTransform` command for each in a
 * single synchronous batch. The document store's coalescing collapses
 * the batch into one undo entry per gesture (commands share a
 * `coalesceKey` of `bone/transform:<id>`).
 *
 * Convention: `buildRuntimeSkeletonFromChain` always emits the synthetic
 * anchor at runtime index 0, so chain bone `i` lives at runtime index
 * `i + 1`. This function relies on that layout.
 */
export function applyFabrikSolution(
  store: DocumentStore,
  _doc: Document,
  chainBoneIds: readonly Id[],
  runtimeSkeleton: Skeleton,
): void {
  if (chainBoneIds.length === 0) return;

  for (let i = 0; i < chainBoneIds.length; i++) {
    const id = chainBoneIds[i]!;
    const bone = runtimeSkeleton.bones[i + 1];
    if (!bone) continue;
    // mat3 layout: [a, b, c, d, tx, ty]. Local rotation angle =
    // atan2(b, a) for the column-major basis used here.
    const a = bone.local[0]!;
    const b = bone.local[1]!;
    const rotation = Math.atan2(b, a);
    logBoneEdit(store, id, () => {
      store.dispatch(setBoneTransform({ id, bind: { rotation } }));
    });
  }
}

// ---------------------------------------------------------------------------
// Internal — 2x3 affine pack matching the skeleton package's mat3 layout
// (column-major basis form: a, b, c, d, tx, ty). Inline so we don't need
// the (internal) `@s2d/skeleton/internal/mat3` module.
// ---------------------------------------------------------------------------

function trsToMat3(tx: number, ty: number, rot: number): Float32Array {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const m = new Float32Array(6);
  m[0] = c;
  m[1] = s;
  m[2] = -s;
  m[3] = c;
  m[4] = tx;
  m[5] = ty;
  return m;
}
