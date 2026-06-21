/**
 * Shared test fixtures — a tiny in-memory document with one animation and
 * a couple of tracks so the timeline tests don't reimplement setup.
 */

import type {
  AnimationDoc,
  Document,
  KeyframeDoc,
  TrackDoc,
} from '@s2d/document';
import { createDocument } from '@s2d/document';

let counter = 0;
function id(prefix: string): string {
  counter++;
  return `${prefix}-${counter}`;
}

export interface Fixture {
  doc: Document;
  animationId: string;
  trackIds: string[];
  keyframeIds: string[];
}

export function makeFixture(): Fixture {
  const doc = createDocument({ fps: 60 });
  const animId = id('anim');

  const boneId = id('bone');
  doc.skeleton.bones[boneId] = {
    id: boneId,
    name: 'arm',
    parentId: null,
    bind: {
      position: [0, 0],
      rotation: 0,
      scale: [1, 1],
      shear: [0, 0],
    },
    length: 1,
    inheritRotation: true,
    inheritScale: true,
  };
  doc.skeleton.rootBoneIds.push(boneId);

  const track: TrackDoc = {
    id: id('track'),
    target: { kind: 'bone', boneId, property: 'rotate' },
    keyframeIds: [],
  };

  const k0: KeyframeDoc = {
    id: id('kf'),
    time: 0,
    value: 0,
    interpolation: 'linear',
  };
  const k1: KeyframeDoc = {
    id: id('kf'),
    time: 0.5,
    value: 1,
    interpolation: 'bezier',
    outTangent: { dt: 0.42, dv: 0 },
    inTangent: { dt: 0.42, dv: 0 },
  };
  const k2: KeyframeDoc = {
    id: id('kf'),
    time: 1.0,
    value: 0.5,
    interpolation: 'linear',
  };

  track.keyframeIds.push(k0.id, k1.id, k2.id);

  const animation: AnimationDoc = {
    id: animId,
    name: 'walk',
    duration: 2,
    tracks: { [track.id]: track },
    keyframes: { [k0.id]: k0, [k1.id]: k1, [k2.id]: k2 },
  };
  doc.animations[animId] = animation;

  return {
    doc,
    animationId: animId,
    trackIds: [track.id],
    keyframeIds: [k0.id, k1.id, k2.id],
  };
}
