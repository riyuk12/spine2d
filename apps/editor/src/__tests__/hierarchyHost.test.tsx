/**
 * Unit tests for HierarchyHost's pure helpers.
 *
 * @testing-library/react isn't (yet) installed in the editor app, so we
 * exercise the tree-building + click-resolution functions directly. The
 * collection-centric layout is what we care about asserting; the click
 * resolver is what wires selections to active collection.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  DocumentStore,
  addBone,
  addCollection,
  addSlot,
  createDocument,
} from '@s2d/document';
import type { Document, Id } from '@s2d/document';

import {
  buildBoneTree,
  buildCollectionTree,
  buildMeshGroupChildren,
  meshGroupId,
  resolveHierarchyClick,
  skelGroupId,
} from '../HierarchyHost';
import {
  __resetActiveCollectionForTests,
  getActiveCollectionId,
  resolveCollectionFromSelection,
  setActiveCollectionId,
  subscribeActiveCollection,
} from '../adapters/activeCollection';

interface Fixture {
  doc: Document;
  cidA: Id;
  cidB: Id;
  boneA1: Id;
  boneA2: Id;
  boneB1: Id;
  slotA: Id;
  slotB: Id;
}

function makeFixture(): Fixture {
  // Start with createDocument's default collection but ignore it — we
  // explicitly add A and B so the test is deterministic regardless of
  // newId() output.
  const seed = createDocument({ name: 'T' });
  const store = new DocumentStore(seed);

  const cidA: Id = 'col-A';
  const cidB: Id = 'col-B';
  store.dispatch(addCollection({ id: cidA, name: 'CharA' }));
  store.dispatch(addCollection({ id: cidB, name: 'CharB' }));

  const boneA1: Id = 'bone-A1';
  const boneA2: Id = 'bone-A2';
  const boneB1: Id = 'bone-B1';
  store.dispatch(
    addBone({ id: boneA1, name: 'root', parentId: null, collectionId: cidA }),
  );
  store.dispatch(
    addBone({ id: boneA2, name: 'child', parentId: boneA1, collectionId: cidA }),
  );
  store.dispatch(
    addBone({ id: boneB1, name: 'root', parentId: null, collectionId: cidB }),
  );

  const slotA: Id = 'slot-A';
  const slotB: Id = 'slot-B';
  store.dispatch(
    addSlot({ id: slotA, name: 'slotA', boneId: boneA1, collectionId: cidA }),
  );
  store.dispatch(
    addSlot({ id: slotB, name: 'slotB', boneId: boneB1, collectionId: cidB }),
  );

  return {
    doc: store.getState(),
    cidA,
    cidB,
    boneA1,
    boneA2,
    boneB1,
    slotA,
    slotB,
  };
}

describe('HierarchyHost tree builders', () => {
  it('buildBoneTree nests children under their parent', () => {
    const f = makeFixture();
    const tree = buildBoneTree(f.doc, f.doc.collections[f.cidA]!.rootBoneIds);
    expect(tree).toHaveLength(1);
    expect(tree[0]?.id).toBe(f.boneA1);
    expect(tree[0]?.kind).toBe('bone');
    expect(tree[0]?.children).toHaveLength(1);
    expect(tree[0]?.children?.[0]?.id).toBe(f.boneA2);
    // Leaf bones have no `children` key
    expect(tree[0]?.children?.[0]?.children).toBeUndefined();
  });

  it('buildMeshGroupChildren returns one entry per slot in collection order', () => {
    const f = makeFixture();
    const colA = f.doc.collections[f.cidA]!;
    const kids = buildMeshGroupChildren(f.doc, colA);
    expect(kids).toHaveLength(1);
    expect(kids[0]?.id).toBe(f.slotA);
    expect(kids[0]?.kind).toBe('slot');
  });

  it('buildCollectionTree emits collection → Mesh/Skeleton groups for every collection', () => {
    const f = makeFixture();
    const tree = buildCollectionTree(f.doc, null);
    // Default + A + B = 3 collections (default has no children but is still emitted)
    const cidsInTree = tree.map((n) => n.id);
    expect(cidsInTree).toContain(f.cidA);
    expect(cidsInTree).toContain(f.cidB);

    const aNode = tree.find((n) => n.id === f.cidA)!;
    expect(aNode.kind).toBe('character');
    expect(aNode.children).toHaveLength(2);

    const meshGroup = aNode.children?.[0]!;
    const skelGroup = aNode.children?.[1]!;
    expect(meshGroup.id).toBe(meshGroupId(f.cidA));
    expect(meshGroup.name).toBe('Mesh');
    expect(meshGroup.kind).toBe('group');
    expect(meshGroup.children?.[0]?.id).toBe(f.slotA);

    expect(skelGroup.id).toBe(skelGroupId(f.cidA));
    expect(skelGroup.name).toBe('Skeleton');
    expect(skelGroup.kind).toBe('group');
    expect(skelGroup.children?.[0]?.id).toBe(f.boneA1);
    expect(skelGroup.children?.[0]?.children?.[0]?.id).toBe(f.boneA2);
  });

  it('buildCollectionTree decorates the active collection name', () => {
    const f = makeFixture();
    const tree = buildCollectionTree(f.doc, f.cidA);
    const aNode = tree.find((n) => n.id === f.cidA)!;
    const bNode = tree.find((n) => n.id === f.cidB)!;
    // Active collection has a leading marker; inactive does not.
    expect(aNode.name).not.toBe(bNode.name);
    expect(aNode.name).toContain('CharA');
    expect(bNode.name).toBe('CharB');
  });
});

describe('HierarchyHost click resolution', () => {
  it('clicking a bone resolves to that bone\'s collection + a leaf selection', () => {
    const f = makeFixture();
    const r = resolveHierarchyClick(f.doc, f.boneA2);
    expect(r.kind).toBe('leaf');
    if (r.kind === 'leaf') {
      expect(r.collectionId).toBe(f.cidA);
      expect(r.selection).toEqual({ kind: 'bone', id: f.boneA2 });
    }
  });

  it('clicking a slot resolves to that slot\'s collection + a leaf selection', () => {
    const f = makeFixture();
    const r = resolveHierarchyClick(f.doc, f.slotB);
    expect(r.kind).toBe('leaf');
    if (r.kind === 'leaf') {
      expect(r.collectionId).toBe(f.cidB);
      expect(r.selection).toEqual({ kind: 'slot', id: f.slotB });
    }
  });

  it('clicking a collection root resolves to collection-only', () => {
    const f = makeFixture();
    const r = resolveHierarchyClick(f.doc, f.cidA);
    expect(r.kind).toBe('collection-only');
    if (r.kind === 'collection-only') {
      expect(r.collectionId).toBe(f.cidA);
    }
  });

  it('clicking a synthetic Mesh group resolves to its collection', () => {
    const f = makeFixture();
    const r = resolveHierarchyClick(f.doc, meshGroupId(f.cidB));
    expect(r.kind).toBe('collection-only');
    if (r.kind === 'collection-only') expect(r.collectionId).toBe(f.cidB);
  });

  it('clicking a synthetic Skeleton group resolves to its collection', () => {
    const f = makeFixture();
    const r = resolveHierarchyClick(f.doc, skelGroupId(f.cidA));
    expect(r.kind).toBe('collection-only');
    if (r.kind === 'collection-only') expect(r.collectionId).toBe(f.cidA);
  });

  it('clicking an unknown id resolves to unknown', () => {
    const f = makeFixture();
    expect(resolveHierarchyClick(f.doc, 'nope').kind).toBe('unknown');
  });
});

describe('resolveCollectionFromSelection', () => {
  it('finds the owning collection of a bone selection', () => {
    const f = makeFixture();
    expect(
      resolveCollectionFromSelection(f.doc, { kind: 'bone', id: f.boneA2 }),
    ).toBe(f.cidA);
  });

  it('returns null for unowned / unknown selections', () => {
    const f = makeFixture();
    expect(resolveCollectionFromSelection(f.doc, null)).toBeNull();
    expect(
      resolveCollectionFromSelection(f.doc, { kind: 'bone', id: 'missing' }),
    ).toBeNull();
  });
});

describe('active collection store', () => {
  beforeEach(() => {
    __resetActiveCollectionForTests();
  });

  it('starts null', () => {
    expect(getActiveCollectionId()).toBeNull();
  });

  it('set / get round-trips and notifies subscribers', () => {
    let calls = 0;
    const unsub = subscribeActiveCollection(() => {
      calls++;
    });
    setActiveCollectionId('xyz');
    expect(getActiveCollectionId()).toBe('xyz');
    expect(calls).toBe(1);
    // same value should not re-notify
    setActiveCollectionId('xyz');
    expect(calls).toBe(1);
    setActiveCollectionId(null);
    expect(calls).toBe(2);
    unsub();
  });
});
