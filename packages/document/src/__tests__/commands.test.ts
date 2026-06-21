import { describe, it, expect } from 'vitest';
import { createDocument } from '../document.js';
import { DocumentStore } from '../store.js';
import {
  addBone,
  removeBone,
  setBoneTransform,
  reparentBone,
  addMesh,
  setMeshVertices,
  addSlot,
  setSlotAttachment,
  setSlotDrawOrder,
  addAnimation,
  renameAnimation,
  setAnimationDuration,
  addState,
  addTransition,
  setInput,
} from '../commands/index.js';

describe('commands do/undo round-trip', () => {
  it('addBone is reversible', () => {
    const store = new DocumentStore(createDocument());
    const before = store.getState();
    store.dispatch(addBone({ name: 'root', parentId: null }));
    expect(Object.keys(store.getState().skeleton.bones)).toHaveLength(1);
    expect(store.getState().skeleton.rootBoneIds).toHaveLength(1);
    store.undo();
    expect(store.getState()).toEqual(before);
  });

  it('removeBone cascades to descendants and is reversible', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(addBone({ id: 'b1', name: 'root', parentId: null }));
    store.dispatch(addBone({ id: 'b2', name: 'child', parentId: 'b1' }));
    store.dispatch(addBone({ id: 'b3', name: 'grandchild', parentId: 'b2' }));
    const before = store.getState();
    store.dispatch(removeBone({ id: 'b1' }));
    expect(store.getState().skeleton.bones).toEqual({});
    store.undo();
    expect(store.getState()).toEqual(before);
  });

  it('setBoneTransform persists and reverses', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(addBone({ id: 'b1', name: 'root', parentId: null }));
    const beforeTransform = store.getState().skeleton.bones.b1!.bind;
    store.dispatch(
      setBoneTransform({ id: 'b1', bind: { position: [10, 20], rotation: 1.5 } }),
    );
    expect(store.getState().skeleton.bones.b1!.bind.position).toEqual([10, 20]);
    store.undo();
    expect(store.getState().skeleton.bones.b1!.bind).toEqual(beforeTransform);
  });

  it('reparentBone rejects cycles', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(addBone({ id: 'b1', name: 'root', parentId: null }));
    store.dispatch(addBone({ id: 'b2', name: 'child', parentId: 'b1' }));
    // Try to make b1 a child of b2 (cycle).
    store.dispatch(reparentBone({ id: 'b1', newParentId: 'b2' }));
    expect(store.getState().skeleton.bones.b1!.parentId).toBe(null);
  });

  it('mesh commands round-trip', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(addMesh({ id: 'm1', name: 'mesh', assetId: null }));
    store.dispatch(setMeshVertices({ id: 'm1', vertices: [0, 0, 1, 0, 0, 1] }));
    expect(store.getState().meshes.m1!.vertices).toEqual([0, 0, 1, 0, 0, 1]);
    store.undo();
    expect(store.getState().meshes.m1!.vertices).toEqual([]);
  });

  it('slot draw-order set and reverses', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(addBone({ id: 'b1', name: 'b', parentId: null }));
    store.dispatch(addSlot({ id: 's1', name: 's1', boneId: 'b1' }));
    store.dispatch(addSlot({ id: 's2', name: 's2', boneId: 'b1' }));
    const before = store.getState().slotOrder;
    expect(before).toEqual(['s1', 's2']);
    store.dispatch(setSlotDrawOrder({ order: ['s2', 's1'] }));
    expect(store.getState().slotOrder).toEqual(['s2', 's1']);
    expect(store.getState().slots.s2!.drawOrder).toBe(0);
    store.undo();
    expect(store.getState().slotOrder).toEqual(['s1', 's2']);
  });

  it('slot attachment switching', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(addBone({ id: 'b1', name: 'b', parentId: null }));
    store.dispatch(addSlot({ id: 's1', name: 's1', boneId: 'b1' }));
    store.dispatch(setSlotAttachment({ id: 's1', attachmentId: 'mesh-1' }));
    expect(store.getState().slots.s1!.attachmentId).toBe('mesh-1');
    store.undo();
    expect(store.getState().slots.s1!.attachmentId).toBe(null);
  });

  it('animation commands', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(addAnimation({ id: 'a1', name: 'idle', duration: 2 }));
    store.dispatch(renameAnimation({ id: 'a1', name: 'walk' }));
    store.dispatch(setAnimationDuration({ id: 'a1', duration: 5 }));
    expect(store.getState().animations.a1!.name).toBe('walk');
    expect(store.getState().animations.a1!.duration).toBe(5);
    store.undo(); store.undo(); store.undo();
    expect(store.getState().animations).toEqual({});
  });

  it('state machine commands', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(addState({ id: 'st1', name: 'idle' }));
    store.dispatch(addState({ id: 'st2', name: 'walk' }));
    store.dispatch(addTransition({ id: 't1', fromStateId: 'st1', toStateId: 'st2' }));
    store.dispatch(setInput({ name: 'speed', kind: 'number', defaultValue: 0 }));
    expect(store.getState().stateMachine.initialStateId).toBe('st1');
    expect(Object.values(store.getState().stateMachine.inputs)[0]!.name).toBe('speed');
  });

  it('setInput updates by name idempotently', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(setInput({ name: 'speed', kind: 'number', defaultValue: 0 }));
    const firstId = Object.keys(store.getState().stateMachine.inputs)[0]!;
    store.dispatch(setInput({ name: 'speed', kind: 'number', defaultValue: 1 }));
    const ids = Object.keys(store.getState().stateMachine.inputs);
    expect(ids).toHaveLength(1);
    expect(ids[0]).toBe(firstId);
    expect(store.getState().stateMachine.inputs[firstId]!.defaultValue).toBe(1);
  });
});

describe('redo', () => {
  it('redo replays the same change', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(addBone({ id: 'b1', name: 'root', parentId: null }));
    store.undo();
    expect(Object.keys(store.getState().skeleton.bones)).toHaveLength(0);
    store.redo();
    expect(store.getState().skeleton.bones.b1!.name).toBe('root');
  });

  it('redo branch is discarded on new dispatch', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(addBone({ id: 'b1', name: 'a', parentId: null }));
    store.dispatch(addBone({ id: 'b2', name: 'b', parentId: null }));
    store.undo();
    expect(store.canRedo()).toBe(true);
    store.dispatch(addBone({ id: 'b3', name: 'c', parentId: null }));
    expect(store.canRedo()).toBe(false);
  });
});
