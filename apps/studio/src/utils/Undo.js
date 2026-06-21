/**
 * Undo / Redo via JSON snapshots.
 *
 * Each meaningful mutation calls `Undo.push(label)` BEFORE mutating; the
 * stack captures the pre-state via `snapshotter()`. Undo restores via
 * `restorer(snap)`. Redo re-applies.
 *
 * The snapshot strategy is deliberately dumb (full project clone) — studio's
 * project state is small enough that this is fast (sub-millisecond) and we
 * avoid the bug surface of granular command pattern bookkeeping. If the
 * stack ever feels heavy we can switch to per-command do/undo functions
 * later without changing the API.
 *
 * Contract:
 *   - `push()` is a no-op while `silent` is true. The undo / redo paths set
 *     `silent` so the restorer's mutations don't reflexively push again.
 *   - Stack capped at MAX_STACK entries; oldest are dropped FIFO.
 *   - Redo stack cleared on any new `push()`.
 */

import { EventBus } from './EventBus.js';

const MAX_STACK = 50;

class _UndoStack {
  constructor() {
    this.undoStack = [];
    this.redoStack = [];
    this.snapshotter = null;
    this.restorer = null;
    this.silent = false;
  }

  /** Wire the (snapshot, restore) pair the stack uses. Call once at boot. */
  setup(snapshotter, restorer) {
    this.snapshotter = snapshotter;
    this.restorer = restorer;
  }

  /** Capture pre-mutation state. Call BEFORE the mutation runs. */
  push(label = '') {
    if (this.silent || !this.snapshotter) return;
    const snap = this.snapshotter();
    this.undoStack.push({ snap, label });
    if (this.undoStack.length > MAX_STACK) this.undoStack.shift();
    this.redoStack.length = 0;
    EventBus.emit('undo:changed');
  }

  undo() {
    if (!this.snapshotter || !this.restorer) return;
    if (this.undoStack.length === 0) return;
    const current = this.snapshotter();
    const { snap, label } = this.undoStack.pop();
    this.redoStack.push({ snap: current, label });
    this.silent = true;
    try {
      this.restorer(snap);
    } finally {
      this.silent = false;
    }
    EventBus.emit('undo:changed');
  }

  redo() {
    if (!this.snapshotter || !this.restorer) return;
    if (this.redoStack.length === 0) return;
    const current = this.snapshotter();
    const { snap, label } = this.redoStack.pop();
    this.undoStack.push({ snap: current, label });
    this.silent = true;
    try {
      this.restorer(snap);
    } finally {
      this.silent = false;
    }
    EventBus.emit('undo:changed');
  }

  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }
  clear() {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    EventBus.emit('undo:changed');
  }
}

export const Undo = new _UndoStack();
