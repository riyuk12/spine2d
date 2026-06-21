/**
 * Tests for the cutoutMode singleton.
 *
 * Behaviour covered:
 *   - default state is { active: false, assetId: null }
 *   - setCutoutMode is a partial-merge (existing fields preserved when not
 *     in `next`)
 *   - subscribers are notified synchronously on every set
 *   - unsubscribe stops future notifications
 *   - a throwing listener does not prevent other listeners from firing
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getCutoutMode,
  setCutoutMode,
  subscribeCutoutMode,
} from '../cutoutMode';

describe('cutoutMode singleton', () => {
  afterEach(() => {
    // Reset the singleton between tests so order doesn't matter.
    setCutoutMode({ active: false, assetId: null });
  });

  it('defaults to inactive with no asset', () => {
    setCutoutMode({ active: false, assetId: null });
    const s = getCutoutMode();
    expect(s.active).toBe(false);
    expect(s.assetId).toBe(null);
  });

  it('setCutoutMode updates state', () => {
    setCutoutMode({ active: true, assetId: 'A1' });
    expect(getCutoutMode()).toEqual({ active: true, assetId: 'A1' });
  });

  it('setCutoutMode partial merge preserves untouched fields', () => {
    setCutoutMode({ active: true, assetId: 'A1' });
    setCutoutMode({ assetId: 'A2' });
    expect(getCutoutMode()).toEqual({ active: true, assetId: 'A2' });
    setCutoutMode({ active: false });
    expect(getCutoutMode()).toEqual({ active: false, assetId: 'A2' });
  });

  it('subscribers are notified synchronously after each set', () => {
    const fn = vi.fn();
    const off = subscribeCutoutMode(fn);
    setCutoutMode({ active: true, assetId: 'X' });
    expect(fn).toHaveBeenCalledTimes(1);
    setCutoutMode({ assetId: 'Y' });
    expect(fn).toHaveBeenCalledTimes(2);
    off();
  });

  it('unsubscribe stops further notifications', () => {
    const fn = vi.fn();
    const off = subscribeCutoutMode(fn);
    setCutoutMode({ active: true, assetId: 'X' });
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    setCutoutMode({ assetId: 'Y' });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('a throwing listener does not interrupt other listeners', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const bad = vi.fn(() => {
      throw new Error('boom');
    });
    const good = vi.fn();
    const offBad = subscribeCutoutMode(bad);
    const offGood = subscribeCutoutMode(good);
    setCutoutMode({ active: true });
    expect(bad).toHaveBeenCalledTimes(1);
    expect(good).toHaveBeenCalledTimes(1);
    expect(errSpy).toHaveBeenCalled();
    offBad();
    offGood();
    errSpy.mockRestore();
  });
});
