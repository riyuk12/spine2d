/**
 * Bounded LIFO undo stack with time-window coalescing.
 *
 *  - `push(cmd)` truncates any redo branch, optionally merges with the most
 *    recent command if it shares a coalesce key and arrived within the
 *    coalesce window, and enforces an upper bound.
 *  - `undo()` / `redo()` move the cursor index without mutating history.
 */

import type { Command } from './command.js';
import { applyPatches } from './command.js';

export interface UndoStackOptions {
  /** Maximum number of entries; oldest are dropped. Default 200. */
  maxEntries?: number;
  /** Coalesce window in milliseconds. Default 500. */
  coalesceWindowMs?: number;
}

export class UndoStack {
  private readonly maxEntries: number;
  private readonly coalesceWindowMs: number;
  private entries: Command[] = [];
  /**
   * Index of the *next* command to redo. Equivalent to `entries.length`
   * when nothing is undone.
   */
  private cursor = 0;

  constructor(options: UndoStackOptions = {}) {
    this.maxEntries = options.maxEntries ?? 200;
    this.coalesceWindowMs = options.coalesceWindowMs ?? 500;
  }

  /** Number of entries currently in history. */
  get size(): number {
    return this.entries.length;
  }

  /** Current cursor — entries at index < cursor are "done". */
  get index(): number {
    return this.cursor;
  }

  canUndo(): boolean {
    return this.cursor > 0;
  }

  canRedo(): boolean {
    return this.cursor < this.entries.length;
  }

  /**
   * Push a command onto the stack.
   *
   *  - If there's a redo branch (cursor < length), it is discarded.
   *  - If the most recent command has the same coalesce key and was
   *    pushed within the coalesce window, the two are merged via the
   *    command's `merge` hook (or, if absent, by chaining inverse
   *    patches so a single undo reverts the entire run).
   *
   * Returns the index of the newly-installed command.
   */
  push(cmd: Command): number {
    // Drop redo branch.
    if (this.cursor < this.entries.length) {
      this.entries.length = this.cursor;
    }

    const prev = this.entries[this.entries.length - 1];
    if (prev && this.shouldCoalesce(prev, cmd)) {
      const merged = this.coalesce(prev, cmd);
      if (merged) {
        this.entries[this.entries.length - 1] = merged;
        this.cursor = this.entries.length;
        return this.cursor - 1;
      }
    }

    this.entries.push(cmd);
    // Trim from the head if over capacity.
    while (this.entries.length > this.maxEntries) {
      this.entries.shift();
    }
    this.cursor = this.entries.length;
    return this.cursor - 1;
  }

  /** Returns the command to undo, then steps the cursor back. */
  popForUndo(): Command | undefined {
    if (!this.canUndo()) return undefined;
    this.cursor -= 1;
    return this.entries[this.cursor];
  }

  /** Returns the command to redo, then steps the cursor forward. */
  popForRedo(): Command | undefined {
    if (!this.canRedo()) return undefined;
    const cmd = this.entries[this.cursor];
    this.cursor += 1;
    return cmd;
  }

  /** Empty the stack. */
  clear(): void {
    this.entries = [];
    this.cursor = 0;
  }

  /** Read-only view for inspection / debugging. */
  snapshot(): { entries: ReadonlyArray<Command>; cursor: number } {
    return { entries: this.entries.slice(), cursor: this.cursor };
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private shouldCoalesce(prev: Command, next: Command): boolean {
    if (!prev.coalesceKey || !next.coalesceKey) return false;
    if (prev.coalesceKey !== next.coalesceKey) return false;
    return next.timestamp - prev.timestamp <= this.coalesceWindowMs;
  }

  /**
   * Combine two commands so undo reverts both as one step. We prefer the
   * command's own `merge` hook (which can be smarter — e.g. only keep the
   * final value), and fall back to chaining patches.
   */
  private coalesce(prev: Command, next: Command): Command | null {
    if (next.merge) {
      const merged = next.merge(prev);
      if (merged) return merged;
    }
    // Generic fallback: keep prev's inversePatches but concatenate next's
    // forward patches so re-applying produces the combined state, and use
    // next's inverse + prev's inverse for undo (in reverse order).
    if (!prev.patches || !prev.inversePatches || !next.patches || !next.inversePatches) {
      return null;
    }
    const combined: Command = {
      ...next,
      type: next.type,
      payload: next.payload,
      timestamp: next.timestamp,
      ...(next.coalesceKey !== undefined ? { coalesceKey: next.coalesceKey } : {}),
      patches: [...prev.patches, ...next.patches],
      inversePatches: [...next.inversePatches, ...prev.inversePatches],
      // Replay against the *pre-prev* document by re-applying combined patches.
      do(doc) {
        return applyPatches(doc, combined.patches!);
      },
      undo(doc) {
        return applyPatches(doc, combined.inversePatches!);
      },
    };
    return combined;
  }
}
