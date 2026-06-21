/**
 * Test helpers for building animations and skeletons without depending on the
 * (still-being-built) @s2d/skeleton package.
 */

import type { SkeletonLike } from '../skeleton-shim.js';
import {
  Interp,
  TrackType,
  type Animation,
  type Keyframe,
  type Track,
} from '../types.js';

export function makeSkeleton(boneCount: number, slotCount = 0): SkeletonLike {
  const bones = new Array(boneCount).fill(null).map((_, i) => ({
    parent: i === 0 ? -1 : i - 1,
    name: `bone${i}`,
  }));
  return {
    bones,
    slots: new Array(slotCount).fill(null).map(() => ({ length: 0 })),
  };
}

export function makeBranchedSkeleton(): SkeletonLike {
  // 0 -> [1 -> [2], 3 -> [4, 5]]
  return {
    bones: [
      { parent: -1, name: 'root' },
      { parent: 0, name: 'a' },
      { parent: 1, name: 'a.tip' },
      { parent: 0, name: 'b' },
      { parent: 3, name: 'b.l' },
      { parent: 3, name: 'b.r' },
    ],
  };
}

export function key(time: number, values: number[], interp: Interp = Interp.Linear): Keyframe {
  return { time, value: new Float32Array(values), interp };
}

export function track(
  type: TrackType,
  targetIndex: number,
  keyframes: Keyframe[],
  property = 0,
): Track {
  return { type, targetIndex, property, keyframes };
}

export function animation(name: string, duration: number, tracks: Track[]): Animation {
  return { name, duration, tracks, events: [] };
}
