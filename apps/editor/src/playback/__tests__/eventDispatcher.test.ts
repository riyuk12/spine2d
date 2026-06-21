/**
 * Tests for the animation event dispatcher.
 *
 * The dispatcher is invoked from `PlaybackController.tick()` via the
 * `onTick(prev, current)` callback. These tests exercise the dispatch
 * function directly with hand-built documents, plus a couple of
 * controller-driven end-to-end runs for wrap and visibility filtering.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDocument, type Document } from '@s2d/document';
import {
  _resetEventDispatcher,
  dispatchAnimationEvents,
  subscribeAnimationEvents,
} from '../eventDispatcher';
import { PlaybackController } from '../playbackController';
import { _reset as resetPlayhead, setPlayhead } from '../playheadStore';

function makeDocWithEventTrack(opts: {
  eventName?: string;
  eventTimes: number[];
  visible?: boolean;
  setActive?: boolean;
  withPayload?: boolean;
}): Document {
  const doc = createDocument({ name: 'test' });
  const animId = 'A1';
  const collectionId = 'C1';
  const trackId = 'T1';
  doc.collections[collectionId] = {
    id: collectionId,
    name: 'C',
    origin: { x: 0, y: 0 },
    rootBoneIds: [],
    slotIds: [],
    activeAnimationId: opts.setActive === false ? null : animId,
    visible: opts.visible !== false,
    locked: false,
  };
  doc.collectionOrder.push(collectionId);
  doc.animations[animId] = {
    id: animId,
    name: 'A',
    collectionId,
    duration: 2,
    tracks: {
      [trackId]: {
        id: trackId,
        target: { kind: 'event', name: opts.eventName ?? 'shoot' },
        keyframeIds: [],
      },
    },
    keyframes: {},
  };
  opts.eventTimes.forEach((time, i) => {
    const kid = `K${i}`;
    doc.animations[animId]!.tracks[trackId]!.keyframeIds.push(kid);
    doc.animations[animId]!.keyframes[kid] = {
      id: kid,
      time,
      value: opts.withPayload ? `payload${i}` : 0,
      interpolation: 'linear',
    };
  });
  return doc;
}

describe('dispatchAnimationEvents', () => {
  beforeEach(() => {
    _resetEventDispatcher();
    resetPlayhead();
  });
  afterEach(() => {
    _resetEventDispatcher();
    resetPlayhead();
  });

  it('does nothing when no listeners are registered', () => {
    const doc = makeDocWithEventTrack({ eventTimes: [0.5] });
    // Should not throw and should not need any listeners.
    expect(() => dispatchAnimationEvents(doc, 0, 1)).not.toThrow();
  });

  it('fires a single keyframe whose time falls in (prev, current]', () => {
    const doc = makeDocWithEventTrack({ eventTimes: [0.5] });
    const fired: Array<{ name: string; time: number }> = [];
    subscribeAnimationEvents((name, time) => fired.push({ name, time }));
    dispatchAnimationEvents(doc, 0, 1);
    expect(fired).toEqual([{ name: 'shoot', time: 0.5 }]);
  });

  it('uses a half-open interval — exact prev does NOT fire, exact current DOES', () => {
    const doc = makeDocWithEventTrack({ eventTimes: [0.3, 0.7] });
    const fired: number[] = [];
    subscribeAnimationEvents((_n, time) => fired.push(time));
    // prev=0.3 → keyframe at 0.3 must NOT fire; current=0.7 → keyframe at 0.7 must fire.
    dispatchAnimationEvents(doc, 0.3, 0.7);
    expect(fired).toEqual([0.7]);
  });

  it('is a no-op when current <= prev (no backward firing)', () => {
    const doc = makeDocWithEventTrack({ eventTimes: [0.5] });
    const fired: number[] = [];
    subscribeAnimationEvents((_n, time) => fired.push(time));
    dispatchAnimationEvents(doc, 1, 0.5); // backward
    dispatchAnimationEvents(doc, 0.5, 0.5); // stationary
    expect(fired).toEqual([]);
  });

  it('fires multiple keyframes in time order within a single range', () => {
    const doc = makeDocWithEventTrack({ eventTimes: [0.2, 0.4, 0.6, 0.8] });
    const fired: number[] = [];
    subscribeAnimationEvents((_n, time) => fired.push(time));
    dispatchAnimationEvents(doc, 0.1, 0.7);
    expect(fired).toEqual([0.2, 0.4, 0.6]);
  });

  it('passes the keyframe value as the event payload', () => {
    const doc = makeDocWithEventTrack({
      eventTimes: [0.3, 0.5],
      withPayload: true,
    });
    const fired: Array<{ name: string; payload: unknown }> = [];
    subscribeAnimationEvents((name, _t, payload) => fired.push({ name, payload }));
    dispatchAnimationEvents(doc, 0, 1);
    expect(fired).toEqual([
      { name: 'shoot', payload: 'payload0' },
      { name: 'shoot', payload: 'payload1' },
    ]);
  });

  it('ignores non-event tracks (e.g. bone translateX)', () => {
    const doc = createDocument({ name: 't' });
    doc.collections.C = {
      id: 'C',
      name: 'C',
      origin: { x: 0, y: 0 },
      rootBoneIds: [],
      slotIds: [],
      activeAnimationId: 'A',
      visible: true,
      locked: false,
    };
    doc.collectionOrder.push('C');
    doc.animations.A = {
      id: 'A',
      name: 'A',
      collectionId: 'C',
      duration: 1,
      tracks: {
        T: {
          id: 'T',
          target: { kind: 'bone', boneId: 'B', property: 'translateX' },
          keyframeIds: ['K'],
        },
      },
      keyframes: {
        K: { id: 'K', time: 0.5, value: 7, interpolation: 'linear' },
      },
    };
    const fired: number[] = [];
    subscribeAnimationEvents((_n, time) => fired.push(time));
    dispatchAnimationEvents(doc, 0, 1);
    expect(fired).toEqual([]);
  });

  it('skips hidden collections', () => {
    const doc = makeDocWithEventTrack({ eventTimes: [0.5], visible: false });
    const fired: number[] = [];
    subscribeAnimationEvents((_n, time) => fired.push(time));
    dispatchAnimationEvents(doc, 0, 1);
    expect(fired).toEqual([]);
  });

  it('skips collections with no active animation', () => {
    const doc = makeDocWithEventTrack({ eventTimes: [0.5], setActive: false });
    const fired: number[] = [];
    subscribeAnimationEvents((_n, time) => fired.push(time));
    dispatchAnimationEvents(doc, 0, 1);
    expect(fired).toEqual([]);
  });

  it('a throwing listener does not break dispatch to the other listeners', () => {
    const doc = makeDocWithEventTrack({ eventTimes: [0.5] });
    const fired: number[] = [];
    subscribeAnimationEvents(() => {
      throw new Error('boom');
    });
    subscribeAnimationEvents((_n, time) => fired.push(time));
    expect(() => dispatchAnimationEvents(doc, 0, 1)).not.toThrow();
    expect(fired).toEqual([0.5]);
  });

  it('unsubscribe stops further events', () => {
    const doc = makeDocWithEventTrack({ eventTimes: [0.3, 0.7] });
    const fired: number[] = [];
    const off = subscribeAnimationEvents((_n, time) => fired.push(time));
    dispatchAnimationEvents(doc, 0, 0.4);
    off();
    dispatchAnimationEvents(doc, 0.4, 1);
    expect(fired).toEqual([0.3]);
  });
});

// ---------------------------------------------------------------------------
// End-to-end through PlaybackController.tick()
// ---------------------------------------------------------------------------

describe('PlaybackController.tick wiring', () => {
  beforeEach(() => {
    _resetEventDispatcher();
    resetPlayhead();
  });
  afterEach(() => {
    _resetEventDispatcher();
    resetPlayhead();
  });

  it('forward tick fires events for the covered interval', () => {
    const doc = makeDocWithEventTrack({ eventTimes: [0.5, 1.5] });
    const fired: number[] = [];
    subscribeAnimationEvents((_n, time) => fired.push(time));
    const ctrl = new PlaybackController({
      getDocument: () => doc,
      onTick: (p, c) => dispatchAnimationEvents(doc, p, c),
    });
    // tick by 1.0s starting from 0 → covers (0, 1] which includes the 0.5 keyframe.
    ctrl.tick(1.0);
    expect(fired).toEqual([0.5]);
  });

  it('on loop wrap, splits dispatch into two ranges so both halves fire', () => {
    // duration is read from doc.animations[A1].duration = 2.
    const doc = makeDocWithEventTrack({ eventTimes: [1.9, 0.1] });
    // keyframeIds must stay sorted by time; reorder explicitly.
    const anim = doc.animations.A1!;
    anim.tracks.T1!.keyframeIds = ['K1', 'K0']; // K1=0.1 first sorted; K0=1.9 second...
    // Whoops, we want K0 (time=1.9) and K1 (time=0.1) — that is NOT sorted.
    // Sort properly:
    const ordered = [...anim.tracks.T1!.keyframeIds].sort(
      (a, b) => (anim.keyframes[a]?.time ?? 0) - (anim.keyframes[b]?.time ?? 0),
    );
    anim.tracks.T1!.keyframeIds = ordered;

    const fired: number[] = [];
    subscribeAnimationEvents((_n, time) => fired.push(time));
    const ctrl = new PlaybackController({
      getDocument: () => doc,
      onTick: (p, c) => dispatchAnimationEvents(doc, p, c),
    });
    setPlayhead(1.8);
    // dt=0.5 → raw=2.3 wraps to 0.3. (1.8, 2] should fire the 1.9 keyframe;
    // (0, 0.3] should fire the 0.1 keyframe.
    ctrl.tick(0.5);
    expect(fired.sort()).toEqual([0.1, 1.9]);
  });

  it('a backward seek (dt<0) does not fire events', () => {
    const doc = makeDocWithEventTrack({ eventTimes: [0.3] });
    const fired: number[] = [];
    subscribeAnimationEvents((_n, time) => fired.push(time));
    const ctrl = new PlaybackController({
      getDocument: () => doc,
      onTick: (p, c) => dispatchAnimationEvents(doc, p, c),
    });
    setPlayhead(0.5);
    ctrl.tick(-0.5);
    expect(fired).toEqual([]);
  });
});
