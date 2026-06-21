/**
 * @s2d/animation — public type model.
 *
 * Track / Keyframe / Pose are the core data structures the sampler operates on.
 * Bone transforms in the Pose are stored as 6 floats per bone:
 *   [tx, ty, rotCos, rotSin, sx, sy]
 * The runtime expands these to mat3 in `applyPoseToSkeleton`.
 */

import type { EventTrack } from './events.js';

export enum TrackType {
  BoneTranslate = 0,
  BoneRotate = 1,
  BoneScale = 2,
  SlotColor = 3,
  SlotAttachment = 4,
  DrawOrder = 5,
  Deform = 6,
  Event = 7,
}

export enum Interp {
  Stepped = 0,
  Linear = 1,
  Bezier = 2,
}

/**
 * A single keyframe at time `time` (milliseconds) carrying 1-4 component values.
 *
 * Component count by TrackType:
 *   BoneTranslate -> 2 (tx, ty)
 *   BoneRotate    -> 1 (radians)
 *   BoneScale     -> 2 (sx, sy)
 *   SlotColor     -> 4 (r, g, b, a in 0..1)
 *   Deform        -> N (offsets concatenated x0,y0,x1,y1,...)
 *
 * `tangentIn` / `tangentOut` are only meaningful for Interp.Bezier and represent
 * cubic-bezier control points in normalized (t, v) space relative to this
 * keyframe and its next neighbour, matching the CSS `cubic-bezier(x1,y1,x2,y2)`
 * convention where x is time and y is value.
 */
export interface Keyframe {
  /** Time in milliseconds. */
  time: number;
  /** 1..4 floats (or larger for deform). Never reallocate — sampler reads only. */
  value: Float32Array;
  interp: Interp;
  tangentIn?: [number, number];
  tangentOut?: [number, number];
}

/**
 * A property track for a single (target, property) pair.
 *
 * `targetIndex` references either a bone index or a slot index depending on
 * `type`. `property` is a track-type-specific sub-channel selector (e.g. 0=x,
 * 1=y for translate tracks where the editor split components).
 */
export interface Track {
  type: TrackType;
  targetIndex: number;
  property: number;
  keyframes: Keyframe[];
}

/** A complete animation clip. `duration` in milliseconds. */
export interface Animation {
  name: string;
  duration: number;
  tracks: Track[];
  events: EventTrack[];
}

/**
 * Pose buffer — the result of sampling an animation at a given time.
 *
 * Layout:
 *   bonesLocal:      6 floats per bone -> [tx, ty, cos, sin, sx, sy]
 *   slotColors:      1 packed RGBA8 uint32 per slot
 *   slotAttachments: 1 int16 per slot (-1 = none)
 *   drawOrder:       1 uint16 slot index per draw position
 *
 * All buffers are pre-sized by `createPose(skeleton)` and are reused across
 * frames — `sample()` mutates in place and never allocates.
 */
export interface Pose {
  bonesLocal: Float32Array;
  slotColors: Uint32Array;
  slotAttachments: Int16Array;
  drawOrder: Uint16Array;
}

/** Bone transform component offsets within `Pose.bonesLocal`. */
export const BONE_STRIDE = 6;
export const BONE_TX = 0;
export const BONE_TY = 1;
export const BONE_COS = 2;
export const BONE_SIN = 3;
export const BONE_SX = 4;
export const BONE_SY = 5;
