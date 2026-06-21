import { describe, expect, it } from 'vitest';
import { KeyframeSelection } from '../selection.js';

describe('KeyframeSelection', () => {
  it('selectOnly replaces and sets anchor', () => {
    const s = new KeyframeSelection();
    s.selectOnly({ trackId: 't1', keyframeId: 'k1' });
    expect(s.size()).toBe(1);
    expect(s.has({ trackId: 't1', keyframeId: 'k1' })).toBe(true);
    s.selectOnly({ trackId: 't1', keyframeId: 'k2' });
    expect(s.list()).toEqual([{ trackId: 't1', keyframeId: 'k2' }]);
  });

  it('addToSelection appends without clearing', () => {
    const s = new KeyframeSelection();
    s.selectOnly({ trackId: 't1', keyframeId: 'k1' });
    s.addToSelection({ trackId: 't1', keyframeId: 'k2' });
    expect(s.size()).toBe(2);
    // No-op if already present.
    s.addToSelection({ trackId: 't1', keyframeId: 'k2' });
    expect(s.size()).toBe(2);
  });

  it('toggle adds then removes', () => {
    const s = new KeyframeSelection();
    s.toggle({ trackId: 't1', keyframeId: 'k1' });
    expect(s.size()).toBe(1);
    s.toggle({ trackId: 't1', keyframeId: 'k1' });
    expect(s.size()).toBe(0);
  });

  it('selectRange selects keyframes between anchor and target', () => {
    const all = [
      { trackId: 't', keyframeId: 'a' },
      { trackId: 't', keyframeId: 'b' },
      { trackId: 't', keyframeId: 'c' },
      { trackId: 't', keyframeId: 'd' },
    ];
    const s = new KeyframeSelection();
    s.selectOnly(all[0]!);
    s.selectRange(all[2]!, all);
    expect(s.list().map((r) => r.keyframeId).sort()).toEqual(['a', 'b', 'c']);
  });

  it('emits to subscribers on change', () => {
    const s = new KeyframeSelection();
    let count = 0;
    const off = s.subscribe(() => count++);
    s.selectOnly({ trackId: 't', keyframeId: 'k' });
    s.addToSelection({ trackId: 't', keyframeId: 'k2' });
    off();
    s.selectOnly({ trackId: 't', keyframeId: 'k3' });
    expect(count).toBe(2);
  });

  it('listForTrack filters by track', () => {
    const s = new KeyframeSelection();
    s.addToSelection({ trackId: 't1', keyframeId: 'a' });
    s.addToSelection({ trackId: 't2', keyframeId: 'b' });
    expect(s.listForTrack('t1')).toEqual([{ trackId: 't1', keyframeId: 'a' }]);
  });
});
