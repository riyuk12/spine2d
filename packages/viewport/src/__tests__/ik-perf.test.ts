/**
 * Performance + correctness regression for the IK tool's FABRIK adapter.
 *
 * The legacy CCD solver re-built every bone's world frame inside the inner
 * loop after every dispatched `setBoneTransform`, dragging frame time
 * above 40ms for a 4-bone chain on commodity hardware. The FABRIK adapter
 * replaces that with a single runtime-skeleton build per gesture plus a
 * fixed-iteration two-pass solve.
 *
 * These thresholds are intentionally generous (5ms / 50ms for 60 calls).
 * They are tripwires for an unintended regression — not microbenchmarks.
 */
import { describe, expect, it } from 'vitest';
import {
  createDocument,
  DocumentStore,
  type Document,
  type Id,
} from '@s2d/document';
import {
  applyFabrikSolution,
  buildRuntimeSkeletonFromChain,
} from '../tools/ik-fabrik-adapter.js';
import { solveFabrik } from '@s2d/skeleton';

/**
 * Build a doc with a 4-bone chain (root -> a -> b -> c), each bone length
 * 50, oriented along +X, anchored at the origin.
 */
function fourBoneChainDoc(): { doc: Document; chain: Id[] } {
  const doc = createDocument();
  const chain: Id[] = ['ik-root', 'ik-a', 'ik-b', 'ik-c'];
  // First bone is a root; siblings inherit each other as parent.
  // Position is relative to parent — chain segments lie head-to-tip
  // along the parent's local +X (length 50).
  for (let i = 0; i < chain.length; i++) {
    const id = chain[i]!;
    const parent = i === 0 ? null : chain[i - 1]!;
    doc.skeleton.bones[id] = {
      id,
      name: id,
      parentId: parent,
      collectionId: 'col-default',
      bind: {
        position: i === 0 ? [0, 0] : [50, 0],
        rotation: 0,
        scale: [1, 1],
        shear: [0, 0],
      },
      length: 50,
      inheritRotation: true,
      inheritScale: true,
    };
  }
  doc.skeleton.rootBoneIds.push(chain[0]!);
  return { doc, chain };
}

function solveOnce(store: DocumentStore, chain: Id[], tx: number, ty: number) {
  const doc = store.getState();
  const { skeleton, chainIndices } = buildRuntimeSkeletonFromChain(doc, chain);
  solveFabrik(skeleton, chainIndices, tx, ty, 8, 1e-3);
  applyFabrikSolution(store, doc, chain, skeleton);
}

describe('IkTool FABRIK adapter — performance', () => {
  it('single solve on a 4-bone chain stays under 5 ms', () => {
    const { doc, chain } = fourBoneChainDoc();
    const store = new DocumentStore(doc);

    // Warm the FABRIK scratch buffers so we don't measure first-call
    // allocation in the timed window.
    solveOnce(store, chain, 100, 50);

    const t0 = performance.now();
    solveOnce(store, chain, 120, 40);
    const dt = performance.now() - t0;

    expect(dt).toBeLessThan(5);
  });

  it('60 solves (1s at 60fps) complete in under 50 ms total', () => {
    const { doc, chain } = fourBoneChainDoc();
    const store = new DocumentStore(doc);

    // Warm-up.
    solveOnce(store, chain, 100, 50);

    const t0 = performance.now();
    for (let i = 0; i < 60; i++) {
      // Vary the target so coalescing on the same coords doesn't make
      // the loop a no-op.
      const tx = 80 + Math.cos(i * 0.1) * 30;
      const ty = Math.sin(i * 0.1) * 30;
      solveOnce(store, chain, tx, ty);
    }
    const dt = performance.now() - t0;

    expect(dt).toBeLessThan(50);
  });

  it('chain bones converge toward the target (sanity)', () => {
    const { doc, chain } = fourBoneChainDoc();
    const store = new DocumentStore(doc);
    // Total reach = 4 * 50 = 200. Target well within reach.
    solveOnce(store, chain, 120, 80);

    // After the solve the document bind rotations should have changed
    // (not all zero) — confirms applyFabrikSolution actually wrote
    // commands back through the store.
    const next = store.getState();
    const sumAbsRot = chain
      .map((id) => Math.abs(next.skeleton.bones[id]!.bind.rotation))
      .reduce((a, b) => a + b, 0);
    expect(sumAbsRot).toBeGreaterThan(0);
  });
});
