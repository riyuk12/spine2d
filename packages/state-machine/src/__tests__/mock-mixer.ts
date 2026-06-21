/**
 * Minimal fake AnimationMixer / AnimationSampler for state-machine unit tests.
 *
 * We deliberately don't depend on a real `@s2d/animation` mixer in these
 * tests because the state machine only interacts with the mixer through a
 * narrow surface: `addLayer`, `removeLayer`, `setWeight`, `setSpeed`,
 * `setTime`, `fadeTo`. Mocking lets us assert on the exact mixer commands the
 * runtime issues without pulling in a real skeleton + sampler.
 */

import type { AnimationMixer, AnimationSampler } from '@s2d/animation';

export interface MockLayer {
  id: number;
  alive: boolean;
  sampler: MockSampler;
  weight: number;
  targetWeight: number;
  fadeFrom: number;
  fadeDuration: number;
  fadeElapsed: number;
  speed: number;
  time: number;
}

export class MockSampler {
  constructor(public readonly animationId: string) {}
}

export class MockMixer {
  layers: MockLayer[] = [];
  private nextId = 0;

  addLayer(sampler: MockSampler, weight: number): number {
    const id = this.nextId++;
    this.layers.push({
      id,
      alive: true,
      sampler,
      weight,
      targetWeight: weight,
      fadeFrom: weight,
      fadeDuration: 0,
      fadeElapsed: 0,
      speed: 1,
      time: 0,
    });
    return id;
  }

  removeLayer(id: number): void {
    const idx = this.layers.findIndex((l) => l.id === id);
    if (idx >= 0) this.layers.splice(idx, 1);
  }

  setWeight(id: number, w: number): void {
    const l = this.find(id);
    if (l === undefined) return;
    l.weight = w;
    l.targetWeight = w;
    l.fadeDuration = 0;
    l.fadeElapsed = 0;
  }

  setSpeed(id: number, s: number): void {
    const l = this.find(id);
    if (l === undefined) return;
    l.speed = s;
  }

  setTime(id: number, t: number): void {
    const l = this.find(id);
    if (l === undefined) return;
    l.time = t;
  }

  fadeTo(id: number, target: number, duration: number): void {
    const l = this.find(id);
    if (l === undefined) return;
    l.fadeFrom = l.weight;
    l.targetWeight = target;
    l.fadeDuration = Math.max(0, duration);
    l.fadeElapsed = 0;
    if (duration <= 0) l.weight = target;
  }

  /** Test helper to advance fades without sampling. */
  advance(dt: number): void {
    for (const l of this.layers) {
      if (l.fadeDuration > 0) {
        l.fadeElapsed += dt;
        if (l.fadeElapsed >= l.fadeDuration) {
          l.weight = l.targetWeight;
          l.fadeDuration = 0;
        } else {
          const t = l.fadeElapsed / l.fadeDuration;
          l.weight = l.fadeFrom + (l.targetWeight - l.fadeFrom) * t;
        }
      }
      l.time += dt * l.speed;
    }
  }

  private find(id: number): MockLayer | undefined {
    return this.layers.find((l) => l.id === id);
  }
}

/**
 * Cast the mock to the real types — the state machine only uses a subset of
 * the API, so this is sound for tests.
 */
export function asMixer(m: MockMixer): AnimationMixer {
  return m as unknown as AnimationMixer;
}
export function asSampler(s: MockSampler): AnimationSampler {
  return s as unknown as AnimationSampler;
}
