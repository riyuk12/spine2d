/**
 * DocumentStore — owns the current document and the undo/redo stack.
 *
 * The store is the only object that can mutate the document. All UI tools
 * dispatch commands through it (never writing to state directly), preserving
 * the invariant that every change passes through undo history.
 */

import type { Command, CommandContext } from './command.js';
import { applyPatches } from './command.js';
import type { Document } from './types.js';
import { UndoStack, type UndoStackOptions } from './undo-stack.js';

export type StoreEvent =
  | { kind: 'commit'; command: Command; prev: Document; next: Document }
  | { kind: 'undo'; command: Command; prev: Document; next: Document }
  | { kind: 'redo'; command: Command; prev: Document; next: Document }
  | { kind: 'replace'; prev: Document; next: Document };

export type Subscriber = (doc: Document, event: StoreEvent) => void;
export type Unsubscribe = () => void;

export interface DocumentStoreOptions extends UndoStackOptions {
  /**
   * Set to true to mark the document as dirty whenever a command is
   * committed (persistence layer uses this to schedule autosave).
   */
  trackDirty?: boolean;
}

export class DocumentStore {
  private doc: Document;
  private readonly subscribers = new Set<Subscriber>();
  private readonly stack: UndoStack;
  private dirty = false;

  constructor(initial: Document, options: DocumentStoreOptions = {}) {
    this.doc = initial;
    this.stack = new UndoStack(options);
  }

  /** Returns the current immutable document. */
  getState(): Document {
    return this.doc;
  }

  /** Subscribe to state changes. Returns an unsubscribe function. */
  subscribe(fn: Subscriber): Unsubscribe {
    this.subscribers.add(fn);
    return () => {
      this.subscribers.delete(fn);
    };
  }

  /** True if the document has been mutated since the last `markClean()`. */
  isDirty(): boolean {
    return this.dirty;
  }

  markClean(): void {
    this.dirty = false;
  }

  /**
   * Apply a command, push it onto the undo stack, and notify subscribers.
   * Returns the new document.
   */
  dispatch(command: Command, ctx?: CommandContext): Document {
    const prev = this.doc;
    const next = command.do(prev, ctx ?? { now: Date.now() });
    this.doc = next;
    this.stack.push(command);
    this.dirty = true;
    this.emit({ kind: 'commit', command, prev, next });
    return next;
  }

  /** Replay an undo. No-op if there's nothing to undo. Returns the (maybe new) document. */
  undo(ctx?: CommandContext): Document {
    const cmd = this.stack.popForUndo();
    if (!cmd) return this.doc;
    const prev = this.doc;
    const next = cmd.undo(prev, ctx ?? { now: Date.now() });
    this.doc = next;
    this.dirty = true;
    this.emit({ kind: 'undo', command: cmd, prev, next });
    return next;
  }

  /** Replay a redo. No-op if there's nothing to redo. */
  redo(ctx?: CommandContext): Document {
    const cmd = this.stack.popForRedo();
    if (!cmd) return this.doc;
    const prev = this.doc;
    // We re-apply via patches when available so timestamps / coalescing stay stable.
    const next = cmd.patches
      ? applyPatches(prev, cmd.patches)
      : cmd.do(prev, ctx ?? { now: Date.now() });
    this.doc = next;
    this.dirty = true;
    this.emit({ kind: 'redo', command: cmd, prev, next });
    return next;
  }

  /**
   * Replace the entire document (e.g. after load from disk). Clears
   * the undo stack — loading a project shouldn't leave stale history.
   */
  replace(next: Document, { clearHistory = true }: { clearHistory?: boolean } = {}): void {
    const prev = this.doc;
    this.doc = next;
    if (clearHistory) this.stack.clear();
    this.dirty = false;
    this.emit({ kind: 'replace', prev, next });
  }

  canUndo(): boolean {
    return this.stack.canUndo();
  }

  canRedo(): boolean {
    return this.stack.canRedo();
  }

  /** Inspect history (read-only). */
  historySnapshot() {
    return this.stack.snapshot();
  }

  // -------------------------------------------------------------------------

  private emit(event: StoreEvent): void {
    for (const fn of this.subscribers) {
      try {
        fn(this.doc, event);
      } catch (err) {
        // Subscribers must not throw; log and continue.
        // eslint-disable-next-line no-console
        console.error('[DocumentStore] subscriber threw:', err);
      }
    }
  }
}
