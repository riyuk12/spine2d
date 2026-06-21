import { describe, expect, it, vi } from 'vitest';
import { PlaybackController } from '../playback.js';

function makeController(opts: Partial<ConstructorParameters<typeof PlaybackController>[0]> = {}) {
  return new PlaybackController({
    duration: 2,
    loop: false,
    now: () => 0,
    raf: () => 0,
    caf: () => undefined,
    ...opts,
  });
}

describe('PlaybackController', () => {
  it('starts stopped at t=0', () => {
    const p = makeController();
    expect(p.isPlaying()).toBe(false);
    expect(p.getTime()).toBe(0);
  });

  it('tick advances time at +1x', () => {
    const p = makeController();
    p.play();
    p.tick(0.5);
    expect(p.getTime()).toBeCloseTo(0.5, 6);
  });

  it('stops at duration when not looping', () => {
    const p = makeController({ duration: 1 });
    p.play();
    p.tick(2);
    expect(p.getTime()).toBe(1);
    expect(p.isPlaying()).toBe(false);
  });

  it('wraps around when looping', () => {
    const p = makeController({ duration: 1, loop: true, loopEnd: 1 });
    p.play();
    p.tick(0.7);
    p.tick(0.7);
    expect(p.isPlaying()).toBe(true);
    expect(p.getTime()).toBeLessThan(1);
    expect(p.getTime()).toBeCloseTo(0.4, 6);
  });

  it('plays backward and stops at 0', () => {
    const p = makeController({ duration: 2 });
    p.scrubTo(1);
    p.play(-1);
    p.tick(2);
    expect(p.getTime()).toBe(0);
    expect(p.isPlaying()).toBe(false);
  });

  it('scrubTo clamps to [0, duration]', () => {
    const p = makeController({ duration: 2 });
    p.scrubTo(-1);
    expect(p.getTime()).toBe(0);
    p.scrubTo(5);
    expect(p.getTime()).toBe(2);
  });

  it('stepFrames advances by exact frame delta', () => {
    const p = makeController({ duration: 2 });
    p.stepFrames(3, 60);
    expect(p.getTime()).toBeCloseTo(3 / 60, 6);
    p.stepFrames(-2, 60);
    expect(p.getTime()).toBeCloseTo(1 / 60, 6);
  });

  it('emits lifecycle events', () => {
    const p = makeController({ duration: 1 });
    const events: string[] = [];
    p.subscribe((_, ev) => events.push(ev.kind));
    p.play();
    p.tick(0.5);
    p.pause();
    p.stop();
    expect(events).toContain('play');
    expect(events).toContain('tick');
    expect(events).toContain('pause');
    expect(events).toContain('stop');
  });

  it('dispose unsubscribes listeners', () => {
    const p = makeController();
    const fn = vi.fn();
    p.subscribe(fn);
    p.dispose();
    p.scrubTo(0.3); // listeners cleared
    expect(fn).not.toHaveBeenCalled();
  });
});
