import { newId } from '../utils/IdGen.js';

export function createRegion(name = 'region') {
  return {
    id: newId('rgn'),
    name,
    drawOrder: 0,
    polygon: [],  // [{x,y},...] atlas pixel coords
    mesh: {
      vertices: [],  // [{id,pos:{x,y},uv:{u,v}}]
      indices: [],   // [i0,i1,i2,...]
    },
    compositeTransform: null,         // {x,y,dx,dy,rotation,scaleX,scaleY,anchorOffsetX,anchorOffsetY} — lazy init
    compositeVertexPositions: null,   // [{x,y},...] parallel to mesh.vertices — lazy init
    parentBoneId: null,               // rigid parenting — whole region follows this bone
  };
}

export function createVertex(x, y, u, v) {
  return { id: newId('vtx'), pos: { x, y }, uv: { u, v } };
}

export function createBone(name = 'bone', parentId = null) {
  return {
    id: newId('bone'),
    name,
    parentId,
    localTransform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 },
    length: 80,
    ikTargetBoneId: null,
    ikBendDir: 1,
    /**
     * Length of the IK chain rooted at this bone's parent and ending at
     * this bone. 2 = analytic two-bone solve (the historical default).
     * 3+ = FABRIK over (chainLength) bones walking up the parent graph.
     */
    ikChainLength: 2,
  };
}

export function createAnimation(name = 'animation') {
  return {
    id: newId('anim'),
    name,
    duration: 2.0,
    tracks: [],  // [{boneId, property, keyframes:[{time,value,easing,inTangent?,outTangent?}]}]
  };
}

/** Property-on-bone value track. Use createEventTrack for events. */
export function createTrack(boneId, property) {
  return { boneId, property, keyframes: [] };
}

/**
 * Event track — fires `EventBus.emit('animation:event', ...)` at each
 * keyframe's time during forward playback. `boneId` is null because
 * events aren't bone-scoped.
 */
export function createEventTrack(name) {
  return { boneId: null, property: 'event', name, keyframes: [] };
}

/**
 * Bezier easing tangents live on the keyframe via `inTangent` and
 * `outTangent`. Both are `{dt, dv}` where `dt` is the time fraction
 * (0..1) of the segment span and `dv` is the value offset. Matches the
 * convention used by `@s2d/document`'s BezierTangent. Tangents are
 * ignored unless `easing === 'bezier'`.
 */
export function createKeyframe(time, value, easing = 'linear') {
  return { time, value, easing };
}

export function createProject() {
  return {
    version: '1.0',
    atlas: { filename: '', width: 0, height: 0 },
    regions: [],
    bones: [],
    skin: { regionBindings: {} },
    animations: [],
  };
}
