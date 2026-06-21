import { describe, it, expect } from 'vitest';
import { createDocument } from '../document.js';
import { DocumentStore } from '../store.js';
import {
  addCollection,
  removeCollection,
  renameCollection,
  setCollectionOrigin,
  setCollectionVisible,
  setCollectionLocked,
  setActiveAnimationForCollection,
  reorderCollections,
  addBoneToCollection,
  removeBoneFromCollection,
  addBone,
  addSlot,
  addMesh,
  addAnimation,
  addKeyframe,
} from '../commands/index.js';

function firstCollectionId(store: DocumentStore): string {
  const id = store.getState().collectionOrder[0];
  if (!id) throw new Error('expected at least one collection');
  return id;
}

describe('collection commands', () => {
  it('createDocument seeds a single Default collection', () => {
    const doc = createDocument();
    expect(doc.collectionOrder).toHaveLength(1);
    const id = doc.collectionOrder[0]!;
    expect(doc.collections[id]?.name).toBe('Default');
    expect(doc.collections[id]?.origin).toEqual({ x: 0, y: 0 });
    expect(doc.collections[id]?.rootBoneIds).toEqual([]);
    expect(doc.collections[id]?.slotIds).toEqual([]);
    expect(doc.collections[id]?.visible).toBe(true);
    expect(doc.collections[id]?.locked).toBe(false);
  });

  it('addCollection appends to collectionOrder and is reversible', () => {
    const store = new DocumentStore(createDocument());
    const before = store.getState();
    store.dispatch(addCollection({ id: 'c2', name: 'Hat' }));
    expect(store.getState().collectionOrder).toHaveLength(2);
    expect(store.getState().collections.c2!.name).toBe('Hat');
    store.undo();
    expect(store.getState()).toEqual(before);
  });

  it('renameCollection updates the name', () => {
    const store = new DocumentStore(createDocument());
    const id = firstCollectionId(store);
    store.dispatch(renameCollection({ id, name: 'Hero' }));
    expect(store.getState().collections[id]!.name).toBe('Hero');
    store.undo();
    expect(store.getState().collections[id]!.name).toBe('Default');
  });

  it('setCollectionOrigin coalesces under the per-collection key', () => {
    const store = new DocumentStore(createDocument());
    const id = firstCollectionId(store);
    const cmd1 = setCollectionOrigin({ id, x: 1, y: 2 });
    const cmd2 = setCollectionOrigin({ id, x: 5, y: 9 });
    expect(cmd1.coalesceKey).toBe(`collection/origin:${id}`);
    expect(cmd2.coalesceKey).toBe(cmd1.coalesceKey);
    store.dispatch(cmd1);
    store.dispatch(cmd2);
    expect(store.getState().collections[id]!.origin).toEqual({ x: 5, y: 9 });
  });

  it('setCollectionVisible / setCollectionLocked toggle flags', () => {
    const store = new DocumentStore(createDocument());
    const id = firstCollectionId(store);
    store.dispatch(setCollectionVisible({ id, visible: false }));
    expect(store.getState().collections[id]!.visible).toBe(false);
    store.dispatch(setCollectionLocked({ id, locked: true }));
    expect(store.getState().collections[id]!.locked).toBe(true);
    store.undo();
    expect(store.getState().collections[id]!.locked).toBe(false);
    store.undo();
    expect(store.getState().collections[id]!.visible).toBe(true);
  });

  it('setActiveAnimationForCollection wires up the Action', () => {
    const store = new DocumentStore(createDocument());
    const id = firstCollectionId(store);
    store.dispatch(addAnimation({ id: 'a1', name: 'walk', collectionId: id }));
    store.dispatch(setActiveAnimationForCollection({ id, animationId: 'a1' }));
    expect(store.getState().collections[id]!.activeAnimationId).toBe('a1');
    store.dispatch(setActiveAnimationForCollection({ id, animationId: null }));
    expect(store.getState().collections[id]!.activeAnimationId).toBe(null);
  });

  it('reorderCollections rewrites collectionOrder; rejects mismatches', () => {
    const store = new DocumentStore(createDocument());
    const first = firstCollectionId(store);
    store.dispatch(addCollection({ id: 'c2', name: 'B' }));
    store.dispatch(addCollection({ id: 'c3', name: 'C' }));
    expect(store.getState().collectionOrder).toEqual([first, 'c2', 'c3']);
    store.dispatch(reorderCollections({ order: ['c3', 'c2', first] }));
    expect(store.getState().collectionOrder).toEqual(['c3', 'c2', first]);
    // Mismatch — no change.
    store.dispatch(reorderCollections({ order: ['c3', 'c2'] }));
    expect(store.getState().collectionOrder).toEqual(['c3', 'c2', first]);
  });

  it('addBone with collectionId tags the bone and updates rootBoneIds', () => {
    const store = new DocumentStore(createDocument());
    const id = firstCollectionId(store);
    store.dispatch(addBone({ id: 'b1', name: 'root', parentId: null, collectionId: id }));
    expect(store.getState().skeleton.bones.b1!.collectionId).toBe(id);
    expect(store.getState().collections[id]!.rootBoneIds).toContain('b1');
  });

  it('addBone without collectionId falls back to first collection', () => {
    const store = new DocumentStore(createDocument());
    const id = firstCollectionId(store);
    store.dispatch(addBone({ id: 'b1', name: 'root', parentId: null }));
    expect(store.getState().skeleton.bones.b1!.collectionId).toBe(id);
    expect(store.getState().collections[id]!.rootBoneIds).toContain('b1');
  });

  it('addSlot tags collection and updates collection.slotIds', () => {
    const store = new DocumentStore(createDocument());
    const id = firstCollectionId(store);
    store.dispatch(addBone({ id: 'b1', name: 'b', parentId: null, collectionId: id }));
    store.dispatch(addSlot({ id: 's1', name: 's1', boneId: 'b1', collectionId: id }));
    expect(store.getState().slots.s1!.collectionId).toBe(id);
    expect(store.getState().collections[id]!.slotIds).toEqual(['s1']);
  });

  it('addMesh tags the collection', () => {
    const store = new DocumentStore(createDocument());
    const id = firstCollectionId(store);
    store.dispatch(addMesh({ id: 'm1', name: 'm', assetId: null, collectionId: id }));
    expect(store.getState().meshes.m1!.collectionId).toBe(id);
  });

  it('addBoneToCollection moves a bone between collections', () => {
    const store = new DocumentStore(createDocument());
    const first = firstCollectionId(store);
    store.dispatch(addCollection({ id: 'c2', name: 'B' }));
    store.dispatch(addBone({ id: 'b1', name: 'root', parentId: null, collectionId: first }));
    expect(store.getState().collections[first]!.rootBoneIds).toContain('b1');
    store.dispatch(addBoneToCollection({ collectionId: 'c2', boneId: 'b1' }));
    expect(store.getState().skeleton.bones.b1!.collectionId).toBe('c2');
    expect(store.getState().collections[first]!.rootBoneIds).not.toContain('b1');
    expect(store.getState().collections.c2!.rootBoneIds).toContain('b1');
  });

  it('removeBoneFromCollection drops the bone from rootBoneIds', () => {
    const store = new DocumentStore(createDocument());
    const id = firstCollectionId(store);
    store.dispatch(addBone({ id: 'b1', name: 'root', parentId: null, collectionId: id }));
    store.dispatch(removeBoneFromCollection({ collectionId: id, boneId: 'b1' }));
    expect(store.getState().collections[id]!.rootBoneIds).not.toContain('b1');
  });

  it('removeCollection cascades to bones, slots, meshes, and animations', () => {
    const store = new DocumentStore(createDocument());
    const id = firstCollectionId(store);
    store.dispatch(addBone({ id: 'b1', name: 'root', parentId: null, collectionId: id }));
    store.dispatch(addBone({ id: 'b2', name: 'child', parentId: 'b1', collectionId: id }));
    store.dispatch(addSlot({ id: 's1', name: 's1', boneId: 'b1', collectionId: id }));
    store.dispatch(addMesh({ id: 'm1', name: 'm1', assetId: null, collectionId: id }));
    store.dispatch(addAnimation({ id: 'a1', name: 'walk', collectionId: id }));
    // Add a track + keyframe so we know nested data dies too.
    const beforeRemove = store.getState();
    expect(Object.keys(beforeRemove.skeleton.bones)).toHaveLength(2);
    expect(Object.keys(beforeRemove.slots)).toHaveLength(1);
    expect(Object.keys(beforeRemove.meshes)).toHaveLength(1);
    expect(Object.keys(beforeRemove.animations)).toHaveLength(1);

    store.dispatch(removeCollection({ id }));
    const after = store.getState();
    expect(after.collections[id]).toBeUndefined();
    expect(after.collectionOrder).not.toContain(id);
    expect(after.skeleton.bones).toEqual({});
    expect(after.skeleton.rootBoneIds).toEqual([]);
    expect(after.slots).toEqual({});
    expect(after.slotOrder).toEqual([]);
    expect(after.meshes).toEqual({});
    expect(after.animations).toEqual({});

    // Reversible.
    store.undo();
    expect(store.getState()).toEqual(beforeRemove);
  });

  it('removeCollection only nukes the targeted collection', () => {
    const store = new DocumentStore(createDocument());
    const keep = firstCollectionId(store);
    store.dispatch(addCollection({ id: 'doomed', name: 'gone' }));
    store.dispatch(addBone({ id: 'bKeep', name: 'keep', parentId: null, collectionId: keep }));
    store.dispatch(addBone({ id: 'bDie', name: 'die', parentId: null, collectionId: 'doomed' }));
    store.dispatch(addSlot({ id: 'sKeep', name: 'sk', boneId: 'bKeep', collectionId: keep }));
    store.dispatch(addSlot({ id: 'sDie', name: 'sd', boneId: 'bDie', collectionId: 'doomed' }));
    store.dispatch(removeCollection({ id: 'doomed' }));
    const after = store.getState();
    expect(after.skeleton.bones.bKeep).toBeDefined();
    expect(after.skeleton.bones.bDie).toBeUndefined();
    expect(after.slots.sKeep).toBeDefined();
    expect(after.slots.sDie).toBeUndefined();
    expect(after.slotOrder).toEqual(['sKeep']);
    expect(after.collections.doomed).toBeUndefined();
  });

  it('animation tagged with collectionId is removed when collection is removed', () => {
    const store = new DocumentStore(createDocument());
    const id = firstCollectionId(store);
    store.dispatch(addAnimation({ id: 'a1', name: 'walk', collectionId: id }));
    // Legacy global animation survives.
    store.dispatch(addAnimation({ id: 'aGlobal', name: 'global', collectionId: null }));
    store.dispatch(removeCollection({ id }));
    const after = store.getState();
    expect(after.animations.a1).toBeUndefined();
    expect(after.animations.aGlobal).toBeDefined();
  });

  it('keyframes inside the removed collection animation die with it', () => {
    const store = new DocumentStore(createDocument());
    const id = firstCollectionId(store);
    store.dispatch(addBone({ id: 'b1', name: 'b', parentId: null, collectionId: id }));
    store.dispatch(addAnimation({ id: 'a1', name: 'walk', collectionId: id }));
    // Inject a track manually (no command exists yet) so we can assert removal.
    const docWithTrack = (() => {
      const next = store.getState();
      const anim = next.animations.a1!;
      // Use a fresh object to keep immutability invariants.
      return {
        ...next,
        animations: {
          ...next.animations,
          a1: {
            ...anim,
            tracks: {
              t1: {
                id: 't1',
                target: { kind: 'bone', boneId: 'b1', property: 'translateX' } as const,
                keyframeIds: [],
              },
            },
          },
        },
      };
    })();
    store.replace(docWithTrack, { clearHistory: false });
    store.dispatch(addKeyframe({
      animationId: 'a1',
      trackId: 't1',
      keyframe: { id: 'k1', time: 0, value: 0, interpolation: 'linear' },
    }));
    expect(store.getState().animations.a1!.keyframes.k1).toBeDefined();
    store.dispatch(removeCollection({ id }));
    expect(store.getState().animations.a1).toBeUndefined();
  });
});

describe('round-trip JSON serialization with collections', () => {
  it('round-trips a document with collections', async () => {
    const { documentToJSON, documentFromJSON } = await import('../serialize.js');
    const store = new DocumentStore(createDocument({ name: 'rt' }));
    const id = firstCollectionId(store);
    store.dispatch(addBone({ id: 'b1', name: 'root', parentId: null, collectionId: id }));
    store.dispatch(addSlot({ id: 's1', name: 's1', boneId: 'b1', collectionId: id }));
    store.dispatch(addMesh({ id: 'm1', name: 'm1', assetId: null, collectionId: id }));
    store.dispatch(addAnimation({ id: 'a1', name: 'walk', collectionId: id }));
    store.dispatch(setCollectionOrigin({ id, x: 10, y: 20 }));
    const before = store.getState();
    const json = documentToJSON(before);
    const after = documentFromJSON(json);
    expect(after).toEqual(before);
    expect(after.collections[id]!.origin).toEqual({ x: 10, y: 20 });
    expect(after.skeleton.bones.b1!.collectionId).toBe(id);
    expect(after.slots.s1!.collectionId).toBe(id);
    expect(after.meshes.m1!.collectionId).toBe(id);
    expect(after.animations.a1!.collectionId).toBe(id);
  });
});
