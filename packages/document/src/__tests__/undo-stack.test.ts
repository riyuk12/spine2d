import { describe, it, expect } from 'vitest';
import { UndoStack } from '../undo-stack.js';
import type { Command } from '../command.js';

function mockCommand(type: string, timestamp: number, coalesceKey?: string): Command {
  return {
    type,
    payload: {},
    timestamp,
    coalesceKey: coalesceKey ?? type,
    patches: [],
    inversePatches: [],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    do: (d: any) => d,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    undo: (d: any) => d,
  };
}

describe('UndoStack', () => {
  it('enforces a bounded size', () => {
    const stack = new UndoStack({ maxEntries: 3 });
    // Use distinct coalesce keys so commands don't merge.
    for (let i = 0; i < 10; i++) {
      stack.push(mockCommand(`op-${i}`, i * 1000, `op-${i}`));
    }
    expect(stack.size).toBe(3);
  });

  it('coalesces same-key commands inside the window', () => {
    const stack = new UndoStack({ coalesceWindowMs: 500 });
    stack.push(mockCommand('drag', 0));
    stack.push(mockCommand('drag', 100));
    stack.push(mockCommand('drag', 300));
    expect(stack.size).toBe(1);
  });

  it('does not coalesce outside the window', () => {
    const stack = new UndoStack({ coalesceWindowMs: 500 });
    stack.push(mockCommand('drag', 0));
    stack.push(mockCommand('drag', 600));
    expect(stack.size).toBe(2);
  });

  it('does not coalesce when keys differ', () => {
    const stack = new UndoStack({ coalesceWindowMs: 500 });
    stack.push(mockCommand('a', 0, 'a'));
    stack.push(mockCommand('b', 100, 'b'));
    expect(stack.size).toBe(2);
  });

  it('discards redo branch on push', () => {
    const stack = new UndoStack();
    stack.push(mockCommand('a', 0, 'a'));
    stack.push(mockCommand('b', 1000, 'b'));
    stack.popForUndo();
    expect(stack.canRedo()).toBe(true);
    stack.push(mockCommand('c', 2000, 'c'));
    expect(stack.canRedo()).toBe(false);
    expect(stack.size).toBe(2);
  });

  it('undo / redo cursor movement', () => {
    const stack = new UndoStack();
    stack.push(mockCommand('a', 0, 'a'));
    stack.push(mockCommand('b', 1000, 'b'));
    expect(stack.canUndo()).toBe(true);
    expect(stack.canRedo()).toBe(false);
    stack.popForUndo();
    expect(stack.canRedo()).toBe(true);
    stack.popForUndo();
    expect(stack.canUndo()).toBe(false);
    stack.popForRedo();
    expect(stack.canUndo()).toBe(true);
  });

  it('clear empties everything', () => {
    const stack = new UndoStack();
    stack.push(mockCommand('a', 0, 'a'));
    stack.push(mockCommand('b', 1000, 'b'));
    stack.clear();
    expect(stack.size).toBe(0);
    expect(stack.canUndo()).toBe(false);
    expect(stack.canRedo()).toBe(false);
  });
});
