import { EventBus } from '../utils/EventBus.js';
import { AnimHelper } from '../core/Animation.js';
import { dispatchEventsInRange } from '../core/AnimationEvents.js';
import { ProjectState } from './ProjectState.js';
import { SelectionState } from './SelectionState.js';

class _AnimationState {
  constructor() {
    this.currentTime = 0;
    this.isPlaying = false;
    this.loop = true;
    this._restTransforms = null; // snapshot of bone transforms at time=0
  }

  get activeAnimation() {
    const id = SelectionState.animationId;
    return ProjectState.project.animations.find(a => a.id === id) ?? null;
  }

  get duration() {
    return this.activeAnimation?.duration ?? 2;
  }

  play() { this.isPlaying = true; }
  pause() { this.isPlaying = false; }
  toggle() { this.isPlaying = !this.isPlaying; }

  /**
   * Jump the playhead. Scrubs do NOT fire events (event firing is forward-
   * play-only per the half-open interval contract).
   */
  setTime(t) {
    this.currentTime = Math.max(0, Math.min(this.duration, t));
    EventBus.emit('time:changed', this.currentTime);
  }

  /**
   * Called each RAF frame with delta seconds.
   * Advances the playhead and dispatches animation events in the half-open
   * `(prev, current]` interval covered by this tick. Loop wraps fire events
   * on BOTH halves so events near the boundary still fire exactly once per
   * cycle.
   */
  tick(dt) {
    if (!this.isPlaying) return;
    const anim = this.activeAnimation;
    const dur = this.duration;
    const prev = this.currentTime;
    let next = prev + dt;

    let wrapped = false;
    if (next >= dur) {
      if (this.loop) {
        next -= dur;
        wrapped = true;
      } else {
        next = dur;
        this.isPlaying = false;
      }
    }
    this.currentTime = next;

    if (anim) {
      if (wrapped) {
        dispatchEventsInRange(anim, prev, dur);
        dispatchEventsInRange(anim, 0, next);
      } else {
        dispatchEventsInRange(anim, prev, next);
      }
    }
    EventBus.emit('time:changed', this.currentTime);
  }

  /** Capture current bone local transforms as rest reference */
  captureRestTransforms() {
    this._restTransforms = {};
    for (const bone of ProjectState.project.bones) {
      this._restTransforms[bone.id] = { ...bone.localTransform };
    }
  }

  /** Apply current animation at currentTime to skeleton */
  applyToSkeleton() {
    const anim = this.activeAnimation;
    if (!anim) return;
    AnimHelper.apply(anim, this.currentTime, ProjectState.hierarchy, this._restTransforms);
  }
}

export const AnimationState = new _AnimationState();
