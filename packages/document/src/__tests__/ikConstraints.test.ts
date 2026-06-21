import { describe, expect, it } from 'vitest';
import { createDocument } from '../document.js';
import { DocumentStore } from '../store.js';
import {
  addIkConstraint,
  removeIkConstraint,
  setIkConstraint,
} from '../commands/ikConstraints.js';

describe('IK constraint commands', () => {
  it('addIkConstraint creates the constraint and registers it in order', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(
      addIkConstraint({
        id: 'IK1',
        name: 'arm',
        chain: ['shoulder', 'elbow'],
        targetBoneId: 'wrist',
        mix: 0.7,
        iterations: 6,
      }),
    );
    const state = store.getState();
    expect(state.skeleton.ikConstraints?.IK1).toBeDefined();
    expect(state.skeleton.ikConstraints?.IK1?.chain).toEqual(['shoulder', 'elbow']);
    expect(state.skeleton.ikConstraints?.IK1?.mix).toBe(0.7);
    expect(state.skeleton.ikConstraints?.IK1?.iterations).toBe(6);
    expect(state.skeleton.ikConstraintOrder).toEqual(['IK1']);
  });

  it('defaults mix to 1 and iterations to 10 when omitted', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(
      addIkConstraint({
        id: 'IK1',
        name: 'leg',
        chain: ['hip', 'knee'],
        targetBoneId: 'foot',
      }),
    );
    const c = store.getState().skeleton.ikConstraints?.IK1;
    expect(c?.mix).toBe(1);
    expect(c?.iterations).toBe(10);
  });

  it('addIkConstraint is undoable and round-trips', () => {
    const store = new DocumentStore(createDocument());
    const before = store.getState();
    store.dispatch(
      addIkConstraint({
        id: 'IK1',
        name: 'arm',
        chain: ['a', 'b'],
        targetBoneId: 't',
      }),
    );
    expect(store.getState().skeleton.ikConstraints?.IK1).toBeDefined();
    store.undo();
    expect(store.getState()).toEqual(before);
  });

  it('removeIkConstraint clears the entry and order, undoably', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(
      addIkConstraint({
        id: 'IK1',
        name: 'arm',
        chain: ['a', 'b'],
        targetBoneId: 't',
      }),
    );
    const after = store.getState();
    store.dispatch(removeIkConstraint({ id: 'IK1' }));
    expect(store.getState().skeleton.ikConstraints?.IK1).toBeUndefined();
    expect(store.getState().skeleton.ikConstraintOrder).toEqual([]);
    store.undo();
    expect(store.getState()).toEqual(after);
  });

  it('setIkConstraint patches individual fields', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(
      addIkConstraint({
        id: 'IK1',
        name: 'arm',
        chain: ['a', 'b'],
        targetBoneId: 't',
        mix: 1,
      }),
    );
    store.dispatch(setIkConstraint({ id: 'IK1', patch: { mix: 0.3 } }));
    expect(store.getState().skeleton.ikConstraints?.IK1?.mix).toBe(0.3);
    // Other fields unchanged.
    expect(store.getState().skeleton.ikConstraints?.IK1?.chain).toEqual(['a', 'b']);
    expect(store.getState().skeleton.ikConstraints?.IK1?.targetBoneId).toBe('t');
  });

  it('setIkConstraint clones the chain array (no aliasing the patch)', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(
      addIkConstraint({
        id: 'IK1',
        name: 'arm',
        chain: ['a', 'b'],
        targetBoneId: 't',
      }),
    );
    const newChain = ['x', 'y', 'z'];
    store.dispatch(setIkConstraint({ id: 'IK1', patch: { chain: newChain } }));
    expect(store.getState().skeleton.ikConstraints?.IK1?.chain).toEqual(['x', 'y', 'z']);
    // Mutating the caller-owned array does NOT affect the doc.
    newChain.push('extra');
    expect(store.getState().skeleton.ikConstraints?.IK1?.chain).toEqual(['x', 'y', 'z']);
  });

  it('preserves order across multiple adds', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(addIkConstraint({ id: 'A', name: 'a', chain: ['1', '2'], targetBoneId: 't' }));
    store.dispatch(addIkConstraint({ id: 'B', name: 'b', chain: ['1', '2'], targetBoneId: 't' }));
    store.dispatch(addIkConstraint({ id: 'C', name: 'c', chain: ['1', '2'], targetBoneId: 't' }));
    expect(store.getState().skeleton.ikConstraintOrder).toEqual(['A', 'B', 'C']);
  });

  it('setIkConstraint with poleBoneId=null clears the pole hint', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(
      addIkConstraint({
        id: 'IK1',
        name: 'arm',
        chain: ['a', 'b'],
        targetBoneId: 't',
        poleBoneId: 'pole',
      }),
    );
    expect(store.getState().skeleton.ikConstraints?.IK1?.poleBoneId).toBe('pole');
    store.dispatch(setIkConstraint({ id: 'IK1', patch: { poleBoneId: null } }));
    expect(store.getState().skeleton.ikConstraints?.IK1?.poleBoneId).toBeUndefined();
  });

  it('setIkConstraint with poleBoneId set then changed reaches the new bone', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(
      addIkConstraint({
        id: 'IK1',
        name: 'arm',
        chain: ['a', 'b'],
        targetBoneId: 't',
      }),
    );
    store.dispatch(setIkConstraint({ id: 'IK1', patch: { poleBoneId: 'pole1' } }));
    expect(store.getState().skeleton.ikConstraints?.IK1?.poleBoneId).toBe('pole1');
    store.dispatch(setIkConstraint({ id: 'IK1', patch: { poleBoneId: 'pole2' } }));
    expect(store.getState().skeleton.ikConstraints?.IK1?.poleBoneId).toBe('pole2');
  });

  it('setIkConstraint with tolerance=null clears the field', () => {
    const store = new DocumentStore(createDocument());
    store.dispatch(
      addIkConstraint({
        id: 'IK1',
        name: 'leg',
        chain: ['a', 'b'],
        targetBoneId: 't',
        tolerance: 0.001,
      }),
    );
    expect(store.getState().skeleton.ikConstraints?.IK1?.tolerance).toBe(0.001);
    store.dispatch(setIkConstraint({ id: 'IK1', patch: { tolerance: null } }));
    expect(store.getState().skeleton.ikConstraints?.IK1?.tolerance).toBeUndefined();
  });
});
