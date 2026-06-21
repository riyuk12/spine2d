/**
 * insertKeyframes — scope resolution + overwrite-at-time behavior.
 *
 * Scene layout (1 collection, 4 bones):
 *
 *     parent
 *     ├── child1
 *     │   └── child2
 *     └── child3
 */

import { describe, expect, it } from 'vitest';
import {
  DocumentStore,
  SelectionStore,
  addBone,
  addCollection,
  createDocument,
  setBoneTransform,
  type Id,
} from '@s2d/document';
import { insertKeyframes } from '../insertKeyframes';

interface Scene {
  store: DocumentStore;
  selection: SelectionStore;
  collectionId: Id;
  parent: Id;
  child1: Id;
  child2: Id;
  child3: Id;
}

function makeScene(): Scene {
  const doc = createDocument({
    name: 'Test',
    canvasWidth: 100,
    canvasHeight: 100,
    fps: 60,
  });
  const store = new DocumentStore(doc);
  const selection = new SelectionStore();

  const collectionId = 'col_test';
  store.dispatch(addCollection({ id: collectionId, name: 'Collection 1' }));

  const parent = 'b_parent';
  const child1 = 'b_child1';
  const child2 = 'b_child2';
  const child3 = 'b_child3';

  store.dispatch(addBone({ id: parent, name: 'parent', parentId: null, collectionId }));
  store.dispatch(addBone({ id: child1, name: 'child1', parentId: parent, collectionId }));
  store.dispatch(addBone({ id: child2, name: 'child2', parentId: child1, collectionId }));
  store.dispatch(addBone({ id: child3, name: 'child3', parentId: parent, collectionId }));

  return { store, selection, collectionId, parent, child1, child2, child3 };
}

function countBoneTracks(store: DocumentStore, animationId: Id, boneId: Id): number {
  const anim = store.getState().animations[animationId];
  if (!anim) return 0;
  let count = 0;
  for (const t of Object.values(anim.tracks)) {
    if (t.target.kind === 'bone' && t.target.boneId === boneId) count++;
  }
  return count;
}

function getAnimationId(store: DocumentStore, collectionId: Id): Id {
  const c = store.getState().collections[collectionId];
  if (!c?.activeAnimationId) throw new Error('no active animation');
  return c.activeAnimationId;
}

describe('insertKeyframes', () => {
  it('scope=bone writes keys for only the selected bone', () => {
    const s = makeScene();
    s.selection.selectOne({ kind: 'bone', id: s.child1 });

    const result = insertKeyframes({
      store: s.store,
      selection: s.selection,
      playheadTime: 0.5,
      activeCollectionId: s.collectionId,
      scope: 'bone',
    });

    expect(result.keyframesWritten).toBeGreaterThan(0);
    const animId = getAnimationId(s.store, s.collectionId);
    expect(countBoneTracks(s.store, animId, s.child1)).toBeGreaterThan(0);
    expect(countBoneTracks(s.store, animId, s.parent)).toBe(0);
    expect(countBoneTracks(s.store, animId, s.child2)).toBe(0);
    expect(countBoneTracks(s.store, animId, s.child3)).toBe(0);
  });

  it('scope=bone+descendants keys parent + all descendants', () => {
    const s = makeScene();
    s.selection.selectOne({ kind: 'bone', id: s.parent });

    insertKeyframes({
      store: s.store,
      selection: s.selection,
      playheadTime: 0,
      activeCollectionId: s.collectionId,
      scope: 'bone+descendants',
    });

    const animId = getAnimationId(s.store, s.collectionId);
    expect(countBoneTracks(s.store, animId, s.parent)).toBeGreaterThan(0);
    expect(countBoneTracks(s.store, animId, s.child1)).toBeGreaterThan(0);
    expect(countBoneTracks(s.store, animId, s.child2)).toBeGreaterThan(0);
    expect(countBoneTracks(s.store, animId, s.child3)).toBeGreaterThan(0);
  });

  it('scope=collection keys every bone in the collection', () => {
    const s = makeScene();
    // No bone selection — collection scope shouldn't need one.

    const result = insertKeyframes({
      store: s.store,
      selection: s.selection,
      playheadTime: 1.0,
      activeCollectionId: s.collectionId,
      scope: 'collection',
    });

    expect(result.keyframesWritten).toBeGreaterThan(0);
    const animId = getAnimationId(s.store, s.collectionId);
    for (const boneId of [s.parent, s.child1, s.child2, s.child3]) {
      expect(countBoneTracks(s.store, animId, boneId)).toBeGreaterThan(0);
    }
  });

  it('overwrites existing keyframe at same time (count unchanged, value updated)', () => {
    const s = makeScene();
    s.selection.selectOne({ kind: 'bone', id: s.child1 });

    // 1st insert.
    insertKeyframes({
      store: s.store,
      selection: s.selection,
      playheadTime: 0.25,
      activeCollectionId: s.collectionId,
      scope: 'bone',
    });

    const animId = getAnimationId(s.store, s.collectionId);

    // Snapshot of (track, keyframe count) per track for the bone after first insert.
    const before = (() => {
      const anim = s.store.getState().animations[animId];
      if (!anim) throw new Error('no anim');
      const counts: Record<string, number> = {};
      for (const t of Object.values(anim.tracks)) {
        if (t.target.kind === 'bone' && t.target.boneId === s.child1) {
          counts[t.id] = t.keyframeIds.length;
        }
      }
      return counts;
    })();

    // Move the bone, then insert again at the same playhead — should overwrite.
    s.store.dispatch(setBoneTransform({ id: s.child1, bind: { position: [9, 9] } }));
    insertKeyframes({
      store: s.store,
      selection: s.selection,
      playheadTime: 0.25,
      activeCollectionId: s.collectionId,
      scope: 'bone',
    });

    const anim = s.store.getState().animations[animId];
    if (!anim) throw new Error('no anim');

    // Counts unchanged per track.
    for (const t of Object.values(anim.tracks)) {
      if (t.target.kind === 'bone' && t.target.boneId === s.child1) {
        expect(t.keyframeIds.length).toBe(before[t.id]);
      }
    }

    // translateX track now holds the updated value.
    const tx = Object.values(anim.tracks).find(
      (t) => t.target.kind === 'bone' && t.target.boneId === s.child1 && t.target.property === 'translateX',
    );
    expect(tx).toBeDefined();
    const kfId = tx!.keyframeIds[0]!;
    const kf = anim.keyframes[kfId];
    expect(kf?.value).toBe(9);
  });

  it('auto-creates a collection animation when none exists', () => {
    const s = makeScene();
    s.selection.selectOne({ kind: 'bone', id: s.child1 });

    // Pre-condition: collection starts with no active animation.
    expect(s.store.getState().collections[s.collectionId]?.activeAnimationId).toBeNull();

    insertKeyframes({
      store: s.store,
      selection: s.selection,
      playheadTime: 0,
      activeCollectionId: s.collectionId,
      scope: 'bone',
    });

    const c = s.store.getState().collections[s.collectionId];
    expect(c?.activeAnimationId).not.toBeNull();
    const anim = s.store.getState().animations[c!.activeAnimationId!];
    expect(anim).toBeDefined();
    expect(anim?.collectionId).toBe(s.collectionId);
  });

  it('does nothing when scope=bone but no bone is selected', () => {
    const s = makeScene();
    // No selection.

    const result = insertKeyframes({
      store: s.store,
      selection: s.selection,
      playheadTime: 0,
      activeCollectionId: s.collectionId,
      scope: 'bone',
    });

    expect(result.keyframesWritten).toBe(0);
    // No animation auto-created either.
    expect(s.store.getState().collections[s.collectionId]?.activeAnimationId).toBeNull();
  });
});
