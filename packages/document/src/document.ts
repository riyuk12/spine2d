/**
 * Document factory + invariants.
 */

import { DOCUMENT_SCHEMA_VERSION } from './types.js';
import type { CollectionDoc, Document, ProjectMeta } from './types.js';
import { newId } from './ids.js';

export interface CreateDocumentOptions {
  name?: string;
  canvasWidth?: number;
  canvasHeight?: number;
  fps?: number;
}

/** Creates a brand-new empty document. */
export function createDocument(opts: CreateDocumentOptions = {}): Document {
  const now = Date.now();
  const meta: ProjectMeta = {
    name: opts.name ?? 'Untitled',
    canvasWidth: opts.canvasWidth ?? 1024,
    canvasHeight: opts.canvasHeight ?? 1024,
    fps: opts.fps ?? 60,
    createdAt: now,
    updatedAt: now,
  };
  const defaultCollectionId = newId();
  const defaultCollection: CollectionDoc = {
    id: defaultCollectionId,
    name: 'Default',
    origin: { x: 0, y: 0 },
    rootBoneIds: [],
    slotIds: [],
    activeAnimationId: null,
    visible: true,
    locked: false,
  };
  return {
    id: newId(),
    version: DOCUMENT_SCHEMA_VERSION,
    meta,
    assets: {},
    skeleton: { rootBoneIds: [], bones: {} },
    meshes: {},
    slots: {},
    slotOrder: [],
    animations: {},
    collections: { [defaultCollectionId]: defaultCollection },
    collectionOrder: [defaultCollectionId],
    stateMachine: {
      states: {},
      transitions: {},
      inputs: {},
      initialStateId: null,
    },
  };
}
