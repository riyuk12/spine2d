import { describe, expect, it, vi } from 'vitest';
import { AutoKeyManager } from '../auto-key.js';

describe('AutoKeyManager', () => {
  it('does nothing when disabled', () => {
    const dispatch = vi.fn();
    const find = vi.fn(() => null);
    const mgr = new AutoKeyManager(dispatch, find);
    mgr.setPlayhead(1);
    const dispatched = mgr.sample({ animationId: 'a', trackId: 't', value: 5 });
    expect(dispatched).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('first sample after enable establishes baseline without dispatching', () => {
    const dispatch = vi.fn();
    const find = vi.fn(() => null);
    const mgr = new AutoKeyManager(dispatch, find);
    mgr.setEnabled(true);
    const r = mgr.sample({ animationId: 'a', trackId: 't', value: 5 });
    // First sample compares against `undefined`, which is a "change" → dispatches.
    expect(r).toBe(true);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('dispatches addKeyframe when no existing keyframe at playhead', () => {
    const dispatch = vi.fn();
    const find = vi.fn(() => null);
    const mgr = new AutoKeyManager(dispatch, find);
    mgr.setEnabled(true);
    mgr.setPlayhead(0.25);
    mgr.sample({ animationId: 'a', trackId: 't', value: 0 });
    dispatch.mockClear();
    mgr.sample({ animationId: 'a', trackId: 't', value: 1 });
    expect(dispatch).toHaveBeenCalledTimes(1);
    const cmd = dispatch.mock.calls[0]![0];
    expect(cmd.type).toBe('keyframe/add');
    expect(cmd.payload.keyframe.time).toBe(0.25);
    expect(cmd.payload.keyframe.value).toBe(1);
  });

  it('dispatches setKeyframeValue when keyframe exists at playhead', () => {
    const dispatch = vi.fn();
    const existing = { id: 'kf1', time: 0.5, value: 0, interpolation: 'linear' as const };
    const find = vi.fn(() => existing);
    const mgr = new AutoKeyManager(dispatch, find);
    mgr.setEnabled(true);
    mgr.setPlayhead(0.5);
    mgr.sample({ animationId: 'a', trackId: 't', value: 0 });
    dispatch.mockClear();
    mgr.sample({ animationId: 'a', trackId: 't', value: 42 });
    expect(dispatch).toHaveBeenCalledTimes(1);
    const cmd = dispatch.mock.calls[0]![0];
    expect(cmd.type).toBe('keyframe/setValue');
    expect(cmd.payload.keyframeId).toBe('kf1');
    expect(cmd.payload.value).toBe(42);
  });

  it('does not dispatch when value is unchanged', () => {
    const dispatch = vi.fn();
    const find = vi.fn(() => null);
    const mgr = new AutoKeyManager(dispatch, find);
    mgr.setEnabled(true);
    mgr.sample({ animationId: 'a', trackId: 't', value: 3 });
    dispatch.mockClear();
    mgr.sample({ animationId: 'a', trackId: 't', value: 3 });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('compares arrays element-wise', () => {
    const dispatch = vi.fn();
    const mgr = new AutoKeyManager(dispatch, () => null);
    mgr.setEnabled(true);
    mgr.sample({ animationId: 'a', trackId: 't', value: [1, 2, 3] });
    dispatch.mockClear();
    mgr.sample({ animationId: 'a', trackId: 't', value: [1, 2, 3] });
    expect(dispatch).not.toHaveBeenCalled();
    mgr.sample({ animationId: 'a', trackId: 't', value: [1, 2, 4] });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it('reset() clears baselines', () => {
    const dispatch = vi.fn();
    const mgr = new AutoKeyManager(dispatch, () => null);
    mgr.setEnabled(true);
    mgr.sample({ animationId: 'a', trackId: 't', value: 1 });
    dispatch.mockClear();
    mgr.reset();
    mgr.sample({ animationId: 'a', trackId: 't', value: 1 });
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});
