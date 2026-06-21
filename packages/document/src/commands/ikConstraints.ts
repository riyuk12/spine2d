/**
 * IK constraint commands.
 *
 * Constraints live on the SkeletonDoc; commands add/remove/reorder them and
 * patch individual fields. Mutations on `chain` and `targetBoneId` are
 * coalesce-keyed so dragging chain-builder UI doesn't pile up undo entries.
 */

import { defineCommand } from '../command.js';
import { newId } from '../ids.js';
import type { Document, Id, IkConstraintDoc } from '../types.js';

function ensureContainers(draft: Document): void {
  if (draft.skeleton.ikConstraints === undefined) {
    draft.skeleton.ikConstraints = {};
  }
  if (draft.skeleton.ikConstraintOrder === undefined) {
    draft.skeleton.ikConstraintOrder = [];
  }
}

export interface AddIkConstraintPayload {
  id?: Id;
  name: string;
  chain: Id[];
  targetBoneId: Id;
  poleBoneId?: Id;
  mix?: number;
  iterations?: number;
  tolerance?: number;
}

export const addIkConstraint = defineCommand<AddIkConstraintPayload>({
  type: 'ik/add',
  apply(draft, payload) {
    ensureContainers(draft);
    const id = payload.id ?? newId();
    const constraint: IkConstraintDoc = {
      id,
      name: payload.name,
      chain: [...payload.chain],
      targetBoneId: payload.targetBoneId,
      mix: payload.mix ?? 1,
      iterations: payload.iterations ?? 10,
      ...(payload.poleBoneId !== undefined ? { poleBoneId: payload.poleBoneId } : {}),
      ...(payload.tolerance !== undefined ? { tolerance: payload.tolerance } : {}),
    };
    draft.skeleton.ikConstraints![id] = constraint;
    if (!draft.skeleton.ikConstraintOrder!.includes(id)) {
      draft.skeleton.ikConstraintOrder!.push(id);
    }
  },
});

export interface RemoveIkConstraintPayload {
  id: Id;
}

export const removeIkConstraint = defineCommand<RemoveIkConstraintPayload>({
  type: 'ik/remove',
  apply(draft, payload) {
    if (draft.skeleton.ikConstraints === undefined) return;
    delete draft.skeleton.ikConstraints[payload.id];
    if (draft.skeleton.ikConstraintOrder !== undefined) {
      const i = draft.skeleton.ikConstraintOrder.indexOf(payload.id);
      if (i !== -1) draft.skeleton.ikConstraintOrder.splice(i, 1);
    }
  },
});

/**
 * Patch shape for `setIkConstraint`. Most fields use the standard "omit to
 * leave alone, supply to update" pattern; the optional bone-id fields
 * additionally accept `null` to *clear* them (no other way to remove an
 * `IkConstraintDoc.poleBoneId` once set).
 */
export interface SetIkConstraintPatch {
  name?: string;
  chain?: Id[];
  targetBoneId?: Id;
  poleBoneId?: Id | null;
  mix?: number;
  iterations?: number;
  tolerance?: number | null;
}

export interface SetIkConstraintPayload {
  id: Id;
  patch: SetIkConstraintPatch;
}

export const setIkConstraint = defineCommand<SetIkConstraintPayload>({
  type: 'ik/set',
  coalesceKey: (p) => `ik/set:${p.id}`,
  apply(draft, payload) {
    const c = draft.skeleton.ikConstraints?.[payload.id];
    if (!c) return;
    const p = payload.patch;
    if (p.name !== undefined) c.name = p.name;
    if (p.chain !== undefined) c.chain = [...p.chain];
    if (p.targetBoneId !== undefined) c.targetBoneId = p.targetBoneId;
    if ('poleBoneId' in p) {
      if (p.poleBoneId === null) delete c.poleBoneId;
      else if (p.poleBoneId !== undefined) c.poleBoneId = p.poleBoneId;
    }
    if (p.mix !== undefined) c.mix = p.mix;
    if (p.iterations !== undefined) c.iterations = p.iterations;
    if ('tolerance' in p) {
      if (p.tolerance === null) delete c.tolerance;
      else if (p.tolerance !== undefined) c.tolerance = p.tolerance;
    }
  },
});
