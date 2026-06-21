import { describe, it, expect, beforeEach } from 'vitest';
import { createDocument } from '../document.js';
import {
  registerMigration,
  migrate,
  listMigrations,
  _resetMigrations,
} from '../migrations.js';
import { DOCUMENT_SCHEMA_VERSION } from '../types.js';
import type { Document } from '../types.js';

describe('migrations', () => {
  beforeEach(() => {
    _resetMigrations();
  });

  it('returns the document unchanged when versions match', () => {
    const doc = createDocument();
    const result = migrate(doc, doc.version);
    expect(result).toEqual(doc);
  });

  it('runs a single registered migration', () => {
    registerMigration(1, 2, (d) => ({ ...d, meta: { ...d.meta, name: 'migrated' } }));
    const doc = { ...createDocument(), version: 1 };
    const out = migrate(doc, 2);
    expect(out.version).toBe(2);
    expect(out.meta.name).toBe('migrated');
  });

  it('chains multiple migrations', () => {
    registerMigration(1, 2, (d) => ({ ...d, meta: { ...d.meta, name: 'v2' } }));
    registerMigration(2, 3, (d) => ({ ...d, meta: { ...d.meta, name: `${d.meta.name}->v3` } }));
    const doc = { ...createDocument(), version: 1 };
    const out = migrate(doc, 3);
    expect(out.version).toBe(3);
    expect(out.meta.name).toBe('v2->v3');
  });

  it('throws when a step is missing', () => {
    registerMigration(1, 2, (d) => ({ ...d, version: 2 }));
    const doc = { ...createDocument(), version: 1 };
    expect(() => migrate(doc, 5)).toThrow(/No migration registered/);
  });

  it('rejects non-increasing migrations', () => {
    expect(() => registerMigration(2, 1, (d) => d)).toThrow();
    expect(() => registerMigration(2, 2, (d) => d)).toThrow();
  });

  it('listMigrations returns a copy', () => {
    registerMigration(1, 2, (d) => d);
    const list1 = listMigrations();
    expect(list1).toHaveLength(1);
    // Mutation of returned array doesn't affect registry.
    (list1 as unknown as { length: number }).length = 0;
    expect(listMigrations()).toHaveLength(1);
  });
});

describe('built-in v1 -> v2 collections migration', () => {
  beforeEach(() => {
    _resetMigrations();
  });

  it('current DOCUMENT_SCHEMA_VERSION includes collections', () => {
    expect(DOCUMENT_SCHEMA_VERSION).toBeGreaterThanOrEqual(2);
  });

  it('wraps a legacy v1 document in a single Default collection', () => {
    // Build an "old format" document by stripping collections + collectionId fields.
    const legacy = {
      id: 'doc1',
      version: 1,
      meta: {
        name: 'legacy',
        canvasWidth: 1024,
        canvasHeight: 1024,
        fps: 60,
        createdAt: 0,
        updatedAt: 0,
      },
      assets: {},
      skeleton: {
        rootBoneIds: ['b1', 'b3'],
        bones: {
          b1: {
            id: 'b1',
            name: 'root',
            parentId: null,
            bind: { position: [0, 0], rotation: 0, scale: [1, 1], shear: [0, 0] },
            length: 0,
            inheritRotation: true,
            inheritScale: true,
          },
          b2: {
            id: 'b2',
            name: 'child',
            parentId: 'b1',
            bind: { position: [10, 0], rotation: 0, scale: [1, 1], shear: [0, 0] },
            length: 0,
            inheritRotation: true,
            inheritScale: true,
          },
          b3: {
            id: 'b3',
            name: 'second-root',
            parentId: null,
            bind: { position: [50, 0], rotation: 0, scale: [1, 1], shear: [0, 0] },
            length: 0,
            inheritRotation: true,
            inheritScale: true,
          },
        },
      },
      meshes: {
        m1: { id: 'm1', name: 'm1', assetId: null, vertices: [], uvs: [], indices: [], weights: [] },
      },
      slots: {
        s1: {
          id: 's1',
          name: 's1',
          boneId: 'b1',
          attachmentId: null,
          attachmentIds: [],
          color: [1, 1, 1, 1],
          blendMode: 'normal',
          drawOrder: 0,
        },
        s2: {
          id: 's2',
          name: 's2',
          boneId: 'b2',
          attachmentId: null,
          attachmentIds: [],
          color: [1, 1, 1, 1],
          blendMode: 'normal',
          drawOrder: 1,
        },
      },
      slotOrder: ['s1', 's2'],
      animations: {
        a1: { id: 'a1', name: 'walk', duration: 1, tracks: {}, keyframes: {} },
      },
      stateMachine: { states: {}, transitions: {}, inputs: {}, initialStateId: null },
    } as unknown as Document;

    const migrated = migrate(legacy, 2);
    expect(migrated.version).toBe(2);
    expect(migrated.collectionOrder).toHaveLength(1);
    const cid = migrated.collectionOrder[0]!;
    const collection = migrated.collections[cid]!;
    expect(collection.name).toBe('Default');
    expect(collection.origin).toEqual({ x: 0, y: 0 });
    // All roots gathered, original order preserved.
    expect(collection.rootBoneIds).toEqual(['b1', 'b3']);
    expect(collection.slotIds).toEqual(['s1', 's2']);
    expect(collection.activeAnimationId).toBe(null);
    expect(collection.visible).toBe(true);
    expect(collection.locked).toBe(false);

    // Every entity is tagged with the new collectionId.
    for (const bone of Object.values(migrated.skeleton.bones)) {
      expect(bone.collectionId).toBe(cid);
    }
    for (const slot of Object.values(migrated.slots)) {
      expect(slot.collectionId).toBe(cid);
    }
    for (const mesh of Object.values(migrated.meshes)) {
      expect(mesh.collectionId).toBe(cid);
    }
    // Animations re-scoped.
    expect(migrated.animations.a1!.collectionId).toBe(cid);

    // Original data preserved.
    expect(migrated.skeleton.bones.b1!.name).toBe('root');
    expect(migrated.slotOrder).toEqual(['s1', 's2']);
  });
});
