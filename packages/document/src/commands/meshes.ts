/**
 * Mesh commands.
 */

import { defineCommand } from '../command.js';
import { newId } from '../ids.js';
import type { CollectionDoc, Document, Id, MeshDoc, VertexWeights } from '../types.js';

function resolveCollectionId(draft: Document, supplied: Id | undefined): Id {
  if (supplied && draft.collections[supplied]) return supplied;
  const first = draft.collectionOrder[0];
  if (first !== undefined && draft.collections[first]) return first;
  const id = newId();
  const collection: CollectionDoc = {
    id,
    name: 'Default',
    origin: { x: 0, y: 0 },
    rootBoneIds: [],
    slotIds: [],
    activeAnimationId: null,
    visible: true,
    locked: false,
  };
  draft.collections[id] = collection;
  draft.collectionOrder.push(id);
  return id;
}

export interface AddMeshPayload {
  id?: Id;
  name: string;
  assetId: Id | null;
  /** Collection this mesh belongs to. Falls back to the first collection if omitted. */
  collectionId?: Id;
  vertices?: number[];
  uvs?: number[];
  indices?: number[];
  weights?: VertexWeights[];
}

export const addMesh = defineCommand<AddMeshPayload>({
  type: 'mesh/add',
  apply(draft, payload) {
    const id = payload.id ?? newId();
    const collectionId = resolveCollectionId(draft, payload.collectionId);
    const mesh: MeshDoc = {
      id,
      name: payload.name,
      collectionId,
      assetId: payload.assetId,
      vertices: payload.vertices ?? [],
      uvs: payload.uvs ?? [],
      indices: payload.indices ?? [],
      weights: payload.weights ?? [],
    };
    draft.meshes[id] = mesh;
  },
});

export interface SetMeshVerticesPayload {
  id: Id;
  vertices: number[];
  /** If true, also replace UVs (lengths must match). */
  uvs?: number[];
}

export const setMeshVertices = defineCommand<SetMeshVerticesPayload>({
  type: 'mesh/setVertices',
  coalesceKey: (p) => `mesh/setVertices:${p.id}`,
  apply(draft, payload) {
    const mesh = draft.meshes[payload.id];
    if (!mesh) return;
    mesh.vertices = payload.vertices.slice();
    if (payload.uvs) mesh.uvs = payload.uvs.slice();
  },
});

export interface SetMeshWeightsPayload {
  id: Id;
  weights: VertexWeights[];
}

export const setMeshWeights = defineCommand<SetMeshWeightsPayload>({
  type: 'mesh/setWeights',
  coalesceKey: (p) => `mesh/setWeights:${p.id}`,
  apply(draft, payload) {
    const mesh = draft.meshes[payload.id];
    if (!mesh) return;
    mesh.weights = payload.weights.map((w) => ({
      boneIds: w.boneIds.slice(),
      weights: w.weights.slice(),
    }));
  },
});
