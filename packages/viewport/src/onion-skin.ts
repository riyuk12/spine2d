/**
 * Onion-skinning ghosts.
 *
 * The viewport renders the live scene every frame; onion-skinning adds
 * extra "ghost" passes of the skeleton at neighbouring keyframe times,
 * blended at low alpha.
 *
 * Render strategy
 * ---------------
 * Previous attempts rendered onion-skin as solid black silhouettes via a
 * full GPU pass — that produced a useless dark blob. We now render the
 * skeleton *wireframe* only (no meshes), reusing the existing SVG
 * `BoneOverlay`. Each ghost frame returns the bone-frame map plus a
 * tint+alpha the overlay can apply directly via CSS opacity and a tint
 * filter, so a single SVG `<g>` per frame is sufficient — no canvas, no
 * extra GPU work.
 *
 * The bookkeeping (which frames, at which alpha) lives here; the actual
 * `<g>` nodes are produced by the viewport integration consuming
 * `OnionSkinFrame.frames` and feeding them to `BoneOverlay`.
 */

import type { Document, Id } from '@s2d/document';
import { computeBoneWorldFrames, type BoneFrame } from './hit-test.js';

/** Direction of a ghost frame relative to the playhead. */
export type OnionSkinDirection = 'past' | 'future';

/** Warm tint for past frames (orange/amber). */
export const ONION_TINT_PAST: readonly [number, number, number] = [
  1.0, 0.62, 0.25,
];
/** Cool tint for future frames (cyan/blue). */
export const ONION_TINT_FUTURE: readonly [number, number, number] = [
  0.30, 0.75, 1.0,
];

export interface OnionSkinFrame {
  /** Time in seconds. */
  time: number;
  /** Alpha multiplier for this ghost, 0..1. */
  alpha: number;
  /** Whether this frame is before or after the playhead. */
  direction: OnionSkinDirection;
  /**
   * RGB tint for the ghost — warm (orange/amber) for past, cool
   * (cyan/blue) for future. Components are 0..1.
   */
  tint: readonly [number, number, number];
  /** CSS color string ready to drop into SVG `stroke`/`fill`. */
  color: string;
  /**
   * Bone world frames at this ghost time. Currently the bind-pose snapshot
   * is reused (animation-driven world transforms live in `@s2d/animation`);
   * downstream callers may swap this for a sampled pose when they wire up
   * the animation evaluator. Either way the shape matches what
   * `BoneOverlay` expects.
   */
  frames: Map<Id, BoneFrame>;
}

export interface OnionSkinConfig {
  enabled: boolean;
  /** Number of frames before the playhead to ghost. */
  before: number;
  /** Number of frames after the playhead to ghost. */
  after: number;
  /** Base alpha at distance=1, multiplied by 1/distance for further frames. */
  baseAlpha: number;
}

export const DEFAULT_ONION_SKIN: OnionSkinConfig = {
  enabled: false,
  before: 2,
  after: 2,
  baseAlpha: 0.3,
};

function tintToCss(
  tint: readonly [number, number, number],
  alpha: number,
): string {
  const r = Math.round(tint[0] * 255);
  const g = Math.round(tint[1] * 255);
  const b = Math.round(tint[2] * 255);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

/**
 * Compute the set of onion-skin ghost frames to render for the current
 * playhead in the active animation. Returns an empty array if onion-skin
 * is disabled or no animation is active.
 *
 * Each returned frame carries everything `BoneOverlay` needs to render
 * itself as a tinted wireframe: a `frames` map, an `alpha`, a CSS `color`,
 * and a `direction` flag for downstream sorting.
 */
export function computeOnionSkinFrames(
  doc: Document,
  animationId: Id | null,
  playheadTime: number,
  fps: number,
  cfg: OnionSkinConfig = DEFAULT_ONION_SKIN,
): OnionSkinFrame[] {
  if (!cfg.enabled || !animationId) return [];
  const anim = doc.animations[animationId];
  if (!anim) return [];

  const step = 1 / Math.max(1, fps);
  const out: OnionSkinFrame[] = [];

  // Bind-pose wireframe is reused for every ghost. When an animation
  // sampler becomes available, swap this single call for per-time sampling.
  const wireframe = computeBoneWorldFrames(doc);

  for (let i = 1; i <= cfg.before; i++) {
    const t = playheadTime - i * step;
    if (t < 0) break;
    const alpha = cfg.baseAlpha / i;
    out.push({
      time: t,
      alpha,
      direction: 'past',
      tint: ONION_TINT_PAST,
      color: tintToCss(ONION_TINT_PAST, alpha),
      frames: wireframe,
    });
  }
  for (let i = 1; i <= cfg.after; i++) {
    const t = playheadTime + i * step;
    if (t > anim.duration) break;
    const alpha = cfg.baseAlpha / i;
    out.push({
      time: t,
      alpha,
      direction: 'future',
      tint: ONION_TINT_FUTURE,
      color: tintToCss(ONION_TINT_FUTURE, alpha),
      frames: wireframe,
    });
  }
  return out;
}

/**
 * Stateful manager — caches the most recent onion-skin config so the
 * Viewport can toggle it via a hotkey without re-creating the object
 * on every render.
 */
export class OnionSkinController {
  config: OnionSkinConfig = { ...DEFAULT_ONION_SKIN };

  toggle(): void {
    this.config = { ...this.config, enabled: !this.config.enabled };
  }

  setEnabled(enabled: boolean): void {
    this.config = { ...this.config, enabled };
  }

  setRange(before: number, after: number): void {
    this.config = { ...this.config, before, after };
  }

  setBaseAlpha(alpha: number): void {
    this.config = {
      ...this.config,
      baseAlpha: Math.max(0, Math.min(1, alpha)),
    };
  }

  framesFor(
    doc: Document,
    animationId: Id | null,
    playheadTime: number,
    fps: number,
  ): OnionSkinFrame[] {
    return computeOnionSkinFrames(
      doc,
      animationId,
      playheadTime,
      fps,
      this.config,
    );
  }
}
