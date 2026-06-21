import { describe, it, expect, vi } from 'vitest';
import { SelectionStore } from '../selection.js';

describe('SelectionStore', () => {
  it('starts empty', () => {
    const sel = new SelectionStore();
    expect(sel.isEmpty()).toBe(true);
    expect(sel.getState().primary).toBe(null);
  });

  it('selectOne replaces selection', () => {
    const sel = new SelectionStore();
    sel.selectOne({ kind: 'bone', id: 'b1' });
    expect(sel.getState().primary).toEqual({ kind: 'bone', id: 'b1' });
    sel.selectOne({ kind: 'bone', id: 'b2' });
    expect(sel.getState().primary).toEqual({ kind: 'bone', id: 'b2' });
    expect(sel.getState().secondary).toHaveLength(0);
  });

  it('add promotes to primary when empty', () => {
    const sel = new SelectionStore();
    sel.add({ kind: 'bone', id: 'b1' });
    expect(sel.getState().primary).toEqual({ kind: 'bone', id: 'b1' });
  });

  it('add extends secondary set', () => {
    const sel = new SelectionStore();
    sel.add({ kind: 'bone', id: 'b1' });
    sel.add({ kind: 'bone', id: 'b2' });
    expect(sel.getState().secondary).toHaveLength(1);
  });

  it('toggle / remove', () => {
    const sel = new SelectionStore();
    sel.add({ kind: 'bone', id: 'b1' });
    sel.toggle({ kind: 'bone', id: 'b1' });
    expect(sel.isEmpty()).toBe(true);
  });

  it('byKind filters', () => {
    const sel = new SelectionStore();
    sel.add({ kind: 'bone', id: 'b1' });
    sel.add({ kind: 'slot', id: 's1' });
    expect(sel.byKind('bone')).toHaveLength(1);
    expect(sel.byKind('slot')).toHaveLength(1);
    expect(sel.byKind('vertex')).toHaveLength(0);
  });

  it('vertex selections carry subIds', () => {
    const sel = new SelectionStore();
    sel.add({ kind: 'vertex', id: 'mesh-1', subId: 3 });
    sel.add({ kind: 'vertex', id: 'mesh-1', subId: 5 });
    expect(sel.byKind('vertex')).toHaveLength(2);
  });

  it('notifies subscribers', () => {
    const sel = new SelectionStore();
    const spy = vi.fn();
    const off = sel.subscribe(spy);
    sel.selectOne({ kind: 'bone', id: 'b1' });
    expect(spy).toHaveBeenCalledTimes(1);
    off();
    sel.selectOne({ kind: 'bone', id: 'b2' });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});
