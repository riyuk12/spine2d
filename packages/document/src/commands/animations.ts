/**
 * Animation-level commands.
 */

import { defineCommand } from '../command.js';
import { newId } from '../ids.js';
import type { AnimationDoc, Id } from '../types.js';

export interface AddAnimationPayload {
  id?: Id;
  name: string;
  duration?: number;
  /**
   * Collection this animation is scoped to. Pass `null` for a legacy
   * global animation. Omit to fall back to the first collection.
   */
  collectionId?: Id | null;
}

export const addAnimation = defineCommand<AddAnimationPayload>({
  type: 'animation/add',
  apply(draft, payload) {
    const id = payload.id ?? newId();
    let collectionId: Id | null;
    if (payload.collectionId === null) {
      collectionId = null;
    } else if (payload.collectionId && draft.collections[payload.collectionId]) {
      collectionId = payload.collectionId;
    } else {
      const first = draft.collectionOrder[0];
      collectionId = first !== undefined && draft.collections[first] ? first : null;
    }
    const anim: AnimationDoc = {
      id,
      name: payload.name,
      collectionId,
      duration: payload.duration ?? 1,
      tracks: {},
      keyframes: {},
    };
    draft.animations[id] = anim;
  },
});

export interface RenameAnimationPayload {
  id: Id;
  name: string;
}

export const renameAnimation = defineCommand<RenameAnimationPayload>({
  type: 'animation/rename',
  apply(draft, payload) {
    const anim = draft.animations[payload.id];
    if (!anim) return;
    anim.name = payload.name;
  },
});

export interface SetAnimationDurationPayload {
  id: Id;
  duration: number;
}

export const setAnimationDuration = defineCommand<SetAnimationDurationPayload>({
  type: 'animation/setDuration',
  coalesceKey: (p) => `animation/setDuration:${p.id}`,
  apply(draft, payload) {
    const anim = draft.animations[payload.id];
    if (!anim) return;
    anim.duration = Math.max(0, payload.duration);
  },
});
