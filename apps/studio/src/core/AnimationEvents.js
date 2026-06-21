/**
 * Animation event dispatcher.
 *
 * Tracks with `property === 'event'` carry named events at specific times.
 * Each AnimationState tick, after the playhead advances, we fire every event
 * whose `time` lies in the half-open interval `(prevTime, currentTime]`.
 *
 * Contract:
 *   - Forward time only. Backward seeks / scrubs do NOT fire.
 *   - On loop wrap the caller invokes us twice: `(prev, duration]` then
 *     `(0, current]` — so events near the loop boundary still fire exactly
 *     once per cycle.
 *   - Listeners run synchronously and are isolated by try/catch so one bad
 *     listener can't take down the playback loop.
 *
 * Track shape (extends the standard `{boneId, property, keyframes}` model):
 *   {
 *     boneId: null,           // events aren't bone-scoped
 *     property: 'event',
 *     name: 'footstep',       // event name fired to listeners
 *     keyframes: [
 *       { time: 0.3, value: { foot: 'left' } },
 *       ...
 *     ],
 *   }
 *
 * Listeners subscribe through `EventBus.on('animation:event', listener)`.
 */

import { EventBus } from '../utils/EventBus.js';

/**
 * Fire every event-track keyframe in `(prevTime, currentTime]`.
 * No-op when current <= prev or when the animation has no event tracks.
 */
export function dispatchEventsInRange(animation, prevTime, currentTime) {
  if (!animation || currentTime <= prevTime) return;
  for (const track of animation.tracks) {
    if (track.property !== 'event') continue;
    const name = track.name ?? 'event';
    const kfs = track.keyframes;
    if (!kfs || kfs.length === 0) continue;
    for (let i = 0; i < kfs.length; i++) {
      const kf = kfs[i];
      // keyframes are sorted by time — bail once past the right edge.
      if (kf.time > currentTime) break;
      if (kf.time > prevTime) {
        try {
          EventBus.emit('animation:event', {
            name,
            time: kf.time,
            payload: kf.value,
          });
        } catch (err) {
          console.error('[AnimationEvents] listener threw', err);
        }
      }
    }
  }
}
