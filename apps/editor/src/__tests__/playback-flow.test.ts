/**
 * Integration test for the editor's playback pipeline:
 *
 *    DocumentStore → insertKeyframes → playheadStore → sampleAnimationForBones
 *    → computeBoneWorldMatrices
 *
 * No React, no canvas — we directly mount a DocumentStore, plant a bone +
 * animation, write keyframes via the same code path the editor's "K" hotkey
 * uses, and drive the playhead store to verify world matrices interpolate
 * smoothly between t=0 and t=duration.
 *
 * This is the test the user requested as "playback-flow.test.ts".
 */

import { describe, expect, it, beforeEach } from 'vitest';
import {
  DocumentStore,
  SelectionStore,
  addAnimation,
  addBone,
  createDocument,
  setActiveAnimationForCollection,
  setBoneTransform,
} from '@s2d/document';
import { insertKeyframes } from '../keyframe/insertKeyframes';
import {
  _reset as resetPlayhead,
  getPlayhead,
  setPlayhead,
} from '../playback/playheadStore';
import {
  buildCollectionBones,
  computeBoneWorldMatrices,
  sampleAnimationForBones,
  type Mat3,
} from '../render/skinning';
import { PlaybackController } from '../playback/playbackController';

interface World {
  store: DocumentStore;
  selection: SelectionStore;
  collectionId: string;
  animationId: string;
  boneAId: string;
  boneBId: string;
}

/** Spin up a minimal document with 1 collection, 2 root bones and 1 active animation. */
function makeWorld(): World {
  const doc = createDocument({ name: 'Test', fps: 60 });
  const store = new DocumentStore(doc);
  const selection = new SelectionStore();

  // Use the (empty) default collection from createDocument as our target.
  const collectionId = doc.collectionOrder[0]!;

  // Add two root bones.
  const boneAId = 'BA';
  const boneBId = 'BB';
  store.dispatch(addBone({ id: boneAId, name: 'A', parentId: null, collectionId, bind: { position: [10, 0] } }));
  store.dispatch(addBone({ id: boneBId, name: 'B', parentId: null, collectionId, bind: { position: [-20, 5] } }));

  // Create + activate an animation on this collection.
  const animationId = 'ANIM';
  store.dispatch(addAnimation({ id: animationId, name: 'A', duration: 1, collectionId }));
  store.dispatch(setActiveAnimationForCollection({ id: collectionId, animationId }));

  return { store, selection, collectionId, animationId, boneAId, boneBId };
}

/**
 * Snapshot every bone's world transform for the active animation at `time`.
 * Returns a plain map for stable test assertions.
 */
function worldSnapshot(w: World, time: number): Record<string, { tx: number; ty: number; angle: number }> {
  setPlayhead(time);
  const doc = w.store.getState();
  const collection = doc.collections[w.collectionId]!;
  const bones = buildCollectionBones(collection, doc.skeleton.bones);
  const anim = doc.animations[w.animationId]!;
  const sample = sampleAnimationForBones(anim, getPlayhead());
  const world = computeBoneWorldMatrices(collection, bones, sample);
  const result: Record<string, { tx: number; ty: number; angle: number }> = {};
  for (const [id, m] of world) {
    const mat = m as Mat3;
    result[id] = {
      tx: mat[6] as number,
      ty: mat[7] as number,
      angle: Math.atan2(mat[1] as number, mat[0] as number),
    };
  }
  return result;
}

// ---------------------------------------------------------------------------

beforeEach(() => {
  resetPlayhead();
});

describe('playback-flow — playheadStore drives world matrices', () => {
  it('insertKeyframes at t=0 and t=1 + scrubbing the playhead → world transforms interpolate', () => {
    const w = makeWorld();

    // Pin bone A as the primary selection so "scope=bone" works for the K
    // insert. (insertKeyframes pulls from selection.getState().primary.)
    w.selection.selectOne({ kind: 'bone', id: w.boneAId });

    // K at t=0 — captures the current bind pose for the active collection.
    setPlayhead(0);
    insertKeyframes({
      store: w.store,
      selection: w.selection,
      playheadTime: 0,
      activeCollectionId: w.collectionId,
      scope: 'collection',
    });

    // Move bone A's bind (this is what the PoseTool does when the user drags
    // a bone in the viewport) and K again at t=1.
    w.store.dispatch(
      setBoneTransform({ id: w.boneAId, bind: { position: [60, 40], rotation: Math.PI / 2 } }),
    );
    w.store.dispatch(
      setBoneTransform({ id: w.boneBId, bind: { position: [-20, 105] } }),
    );
    setPlayhead(1);
    insertKeyframes({
      store: w.store,
      selection: w.selection,
      playheadTime: 1,
      activeCollectionId: w.collectionId,
      scope: 'collection',
    });

    // After both inserts the active animation should have tracks for every
    // animated channel of both bones (translateX/Y, rotate, scaleX/Y = 5
    // channels × 2 bones = 10 tracks).
    const anim = w.store.getState().animations[w.animationId]!;
    const boneTracks = Object.values(anim.tracks).filter(
      (t) => t.target.kind === 'bone',
    );
    expect(boneTracks.length).toBe(10);

    // Snapshot at t=0 — bone A should still be at (10, 0) because we inserted
    // the keyframe BEFORE moving the bone. Bone B at (-20, 5).
    //
    // Note: at this point the bone's current bind has been moved, but the
    // sample at t=0 should override back to the bind-at-insert-time (60,40
    // for A, -20,105 for B — these are the values at t=1 since K2 was the
    // last write… wait, K at t=0 wrote (10,0) for A; K at t=1 wrote (60,40).
    // So the t=0 sample should give us (10,0) and t=1 should give (60,40).
    const t0 = worldSnapshot(w, 0);
    expect(t0[w.boneAId]!.tx).toBeCloseTo(10, 4);
    expect(t0[w.boneAId]!.ty).toBeCloseTo(0, 4);
    expect(t0[w.boneAId]!.angle).toBeCloseTo(0, 4);
    expect(t0[w.boneBId]!.tx).toBeCloseTo(-20, 4);
    expect(t0[w.boneBId]!.ty).toBeCloseTo(5, 4);

    // Snapshot at t=1.
    const t1 = worldSnapshot(w, 1);
    expect(t1[w.boneAId]!.tx).toBeCloseTo(60, 4);
    expect(t1[w.boneAId]!.ty).toBeCloseTo(40, 4);
    expect(t1[w.boneAId]!.angle).toBeCloseTo(Math.PI / 2, 4);
    expect(t1[w.boneBId]!.tx).toBeCloseTo(-20, 4);
    expect(t1[w.boneBId]!.ty).toBeCloseTo(105, 4);

    // Snapshot at t=0.5 — must be the linear midpoint.
    const tm = worldSnapshot(w, 0.5);
    expect(tm[w.boneAId]!.tx).toBeCloseTo(35, 4);
    expect(tm[w.boneAId]!.ty).toBeCloseTo(20, 4);
    expect(tm[w.boneAId]!.angle).toBeCloseTo(Math.PI / 4, 4);
    expect(tm[w.boneBId]!.tx).toBeCloseTo(-20, 4);
    expect(tm[w.boneBId]!.ty).toBeCloseTo(55, 4);
  });

  it('bone world positions actually change between snapshots — no NaN, no all-zeros', () => {
    const w = makeWorld();
    w.selection.selectOne({ kind: 'bone', id: w.boneAId });

    insertKeyframes({
      store: w.store,
      selection: w.selection,
      playheadTime: 0,
      activeCollectionId: w.collectionId,
      scope: 'collection',
    });
    w.store.dispatch(setBoneTransform({ id: w.boneAId, bind: { position: [500, 250] } }));
    insertKeyframes({
      store: w.store,
      selection: w.selection,
      playheadTime: 1,
      activeCollectionId: w.collectionId,
      scope: 'collection',
    });

    const snaps = [0, 0.25, 0.5, 0.75, 1].map((t) => worldSnapshot(w, t));
    // Each snapshot must contain bone A and B with finite numbers.
    for (const s of snaps) {
      expect(s[w.boneAId]).toBeDefined();
      expect(s[w.boneBId]).toBeDefined();
      expect(Number.isFinite(s[w.boneAId]!.tx)).toBe(true);
      expect(Number.isFinite(s[w.boneAId]!.ty)).toBe(true);
      expect(Number.isFinite(s[w.boneAId]!.angle)).toBe(true);
    }
    // Strict monotonic increase in bone A's tx between samples.
    for (let i = 1; i < snaps.length; i++) {
      expect(snaps[i]![w.boneAId]!.tx).toBeGreaterThan(snaps[i - 1]![w.boneAId]!.tx);
    }
    // Total displacement ≈ (500 - 10, 250 - 0) = (490, 250).
    expect(snaps[snaps.length - 1]![w.boneAId]!.tx - snaps[0]![w.boneAId]!.tx).toBeCloseTo(490, 4);
    expect(snaps[snaps.length - 1]![w.boneAId]!.ty - snaps[0]![w.boneAId]!.ty).toBeCloseTo(250, 4);
  });
});

describe('playback-flow — PlaybackController advances the playhead store', () => {
  it('tick() with manual dt walks the playhead from 0 toward duration and wraps', () => {
    resetPlayhead();
    const w = makeWorld();
    w.selection.selectOne({ kind: 'bone', id: w.boneAId });
    insertKeyframes({
      store: w.store,
      selection: w.selection,
      playheadTime: 0,
      activeCollectionId: w.collectionId,
      scope: 'collection',
    });
    w.store.dispatch(setBoneTransform({ id: w.boneAId, bind: { position: [100, 0] } }));
    insertKeyframes({
      store: w.store,
      selection: w.selection,
      playheadTime: 1,
      activeCollectionId: w.collectionId,
      scope: 'collection',
    });

    const ctl = new PlaybackController({
      getDocument: () => w.store.getState(),
      // Synthetic now/raf — we drive tick manually.
      now: () => 0,
      raf: () => 0,
      caf: () => {},
    });
    expect(ctl.loopDuration()).toBeCloseTo(1, 6);

    ctl.play();
    ctl.tick(0.3);
    expect(getPlayhead()).toBeCloseTo(0.3, 6);
    ctl.tick(0.3);
    expect(getPlayhead()).toBeCloseTo(0.6, 6);
    // 1.0s+ → wraps via modulo.
    ctl.tick(0.5);
    expect(getPlayhead()).toBeCloseTo(0.1, 6);

    ctl.pause();
    const before = getPlayhead();
    // Paused: tick is a no-op for the rAF loop, but explicit `tick()` still
    // advances (this is documented test seam behavior). What we test here is
    // that `pause()` halts the controller's `playing` flag.
    expect(ctl.isPlaying()).toBe(false);
    // Sanity: stop rewinds.
    ctl.stop();
    expect(getPlayhead()).toBe(0);
    // `before` was not zero so stop did real work.
    expect(before).not.toBe(0);
  });

  it('loopDuration falls back to keyframe times when animation.duration is stale', () => {
    const doc = createDocument();
    const store = new DocumentStore(doc);
    const cid = doc.collectionOrder[0]!;
    store.dispatch(addBone({ id: 'B', name: 'B', parentId: null, collectionId: cid }));
    // Create an animation with a TINY duration but a keyframe past it.
    store.dispatch(addAnimation({ id: 'ANIM', name: 'A', duration: 0.1, collectionId: cid }));
    store.dispatch(setActiveAnimationForCollection({ id: cid, animationId: 'ANIM' }));

    // Push a keyframe at t=2 via the public insertKeyframes path (which
    // auto-creates any missing tracks).
    const sel = new SelectionStore();
    sel.selectOne({ kind: 'bone', id: 'B' });
    insertKeyframes({
      store,
      selection: sel,
      playheadTime: 2,
      activeCollectionId: cid,
      scope: 'bone',
    });

    const ctl = new PlaybackController({ getDocument: () => store.getState() });
    // Duration (0.1) is small but keyframe time (2) larger → controller
    // picks the keyframe time so playback covers the authored range.
    expect(ctl.loopDuration()).toBeGreaterThanOrEqual(2);
  });
});
