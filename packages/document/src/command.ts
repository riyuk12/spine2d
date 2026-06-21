/**
 * Command pattern + Immer-patch-backed inversion.
 *
 * Commands are the only legitimate way to mutate a document. Each command
 * stores enough information to invert itself — we use Immer's
 * `produceWithPatches` to capture forward and inverse JSON-patch lists, so
 * memory cost per command is proportional to the size of the change, not
 * to the size of the document.
 */

// @ts-ignore — `immer` declared in package.json deps; not installed in test env.
import { produceWithPatches, applyPatches as immerApplyPatches, enablePatches } from 'immer';
import type { Document } from './types.js';

// Enable Immer's patch tracking — must be called before any produceWithPatches.
try {
  // @ts-ignore — enablePatches is a side-effectful module hook.
  enablePatches?.();
} catch {
  // ignore if already enabled or shimmed
}

// ---------------------------------------------------------------------------
// JSON Patch (Immer shape)
// ---------------------------------------------------------------------------

/** Subset of RFC 6902-shaped patches as emitted by Immer. */
export interface JSONPatch {
  op: 'add' | 'remove' | 'replace';
  path: (string | number)[];
  value?: unknown;
}

// ---------------------------------------------------------------------------
// Command interface
// ---------------------------------------------------------------------------

/**
 * A command is the basic unit of work in the undo stack.
 *
 * The "imperative" form provides `do()` and `undo()` for full control; the
 * "patch" form (preferred) is generated automatically by the
 * `defineCommand` helper using Immer patches.
 */
export interface Command<P = unknown> {
  /** Discriminator used for coalescing and debugging. */
  type: string;
  /** Original payload (for serialization / replay). */
  payload: P;
  /** Apply the command — returns the new document. */
  do(doc: Document, ctx?: CommandContext): Document;
  /** Revert the command — returns the original document. */
  undo(doc: Document, ctx?: CommandContext): Document;
  /** Wall-clock time the command was created (used for coalescing). */
  timestamp: number;
  /** Forward patches (Immer output). Populated after first `do()`. */
  patches?: JSONPatch[];
  /** Inverse patches (Immer output). Populated after first `do()`. */
  inversePatches?: JSONPatch[];
  /**
   * Optional coalesce key — two consecutive commands with the same
   * non-empty key collapse into one undo entry. Defaults to `type`.
   */
  coalesceKey?: string;
  /**
   * Hook for merging this command's effect with a previous identical-key
   * command. Returns a merged command, or null to keep them separate.
   */
  merge?(previous: Command<P>): Command<P> | null;
}

/** Optional execution context passed to do/undo — kept open for tools. */
export interface CommandContext {
  /** Wall-clock time of dispatch. */
  now: number;
  /** Caller-supplied data (e.g. selection store, asset cache). */
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Patch helpers
// ---------------------------------------------------------------------------

/** Apply a list of Immer patches to a document and return the new document. */
export function applyPatches(doc: Document, patches: JSONPatch[]): Document {
  // @ts-ignore — Immer types may be unavailable in this env.
  return immerApplyPatches(doc, patches as unknown as never);
}

// ---------------------------------------------------------------------------
// defineCommand — factory used by every built-in command
// ---------------------------------------------------------------------------

export interface DefineCommandOptions<P> {
  type: string;
  /**
   * Producer function — mutates `draft` to apply the change. Immer captures
   * forward + inverse patches automatically.
   */
  apply: (draft: Document, payload: P, ctx?: CommandContext) => void;
  /** Optional override for the coalesce key. */
  coalesceKey?: (payload: P) => string | undefined;
  /** Optional merge — combine two adjacent same-key commands. */
  merge?(previous: Command<P>, next: Command<P>): Command<P> | null;
}

/**
 * Defines a command factory. The returned function takes a payload and
 * yields a `Command` instance ready for `DocumentStore.dispatch`.
 */
export function defineCommand<P>(opts: DefineCommandOptions<P>) {
  return (payload: P): Command<P> => {
    const cmd: Command<P> = {
      type: opts.type,
      payload,
      timestamp: Date.now(),
      coalesceKey: opts.coalesceKey?.(payload) ?? opts.type,
      do(doc, ctx) {
        // @ts-ignore — Immer types.
        const [next, patches, inversePatches] = produceWithPatches(
          doc,
          (draft: Document) => {
            opts.apply(draft, payload, ctx);
          },
        );
        cmd.patches = patches as JSONPatch[];
        cmd.inversePatches = inversePatches as JSONPatch[];
        return next as Document;
      },
      undo(doc) {
        if (!cmd.inversePatches) {
          throw new Error(
            `Command "${cmd.type}" cannot be undone: it has not been applied yet.`,
          );
        }
        return applyPatches(doc, cmd.inversePatches);
      },
    };
    if (opts.merge) {
      cmd.merge = (previous: Command<P>) => opts.merge!(previous, cmd);
    }
    return cmd;
  };
}
