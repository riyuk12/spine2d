/**
 * @s2d/document — public surface.
 *
 * This module owns the editor's source-of-truth state and the undo/redo
 * stack. See CONTRACT.md for the full public API and example usage.
 */

// ---- Types -----------------------------------------------------------------
export * from './types.js';

// ---- IDs / Document factory -----------------------------------------------
export { newId, isId } from './ids.js';
export { createDocument } from './document.js';
export type { CreateDocumentOptions } from './document.js';

// ---- Command pattern ------------------------------------------------------
export {
  defineCommand,
  applyPatches,
} from './command.js';
export type {
  Command,
  CommandContext,
  DefineCommandOptions,
  JSONPatch,
} from './command.js';

// ---- Built-in commands ----------------------------------------------------
export * from './commands/index.js';

// ---- Store + undo stack ---------------------------------------------------
export { DocumentStore } from './store.js';
export type {
  Subscriber,
  Unsubscribe,
  StoreEvent,
  DocumentStoreOptions,
} from './store.js';

export { UndoStack } from './undo-stack.js';
export type { UndoStackOptions } from './undo-stack.js';

// ---- Selection (separate from undo) ---------------------------------------
export { SelectionStore } from './selection.js';
export type {
  SelectionItem,
  SelectionKind,
  SelectionSnapshot,
  SelectionSubscriber,
} from './selection.js';

// ---- Serialization --------------------------------------------------------
export {
  documentToJSON,
  documentFromJSON,
  encodeValue,
  decodeValue,
} from './serialize.js';

// ---- Migrations -----------------------------------------------------------
export {
  registerMigration,
  migrate,
  listMigrations,
  _resetMigrations,
} from './migrations.js';
export type { MigrationFn } from './migrations.js';

// Persistence adapters intentionally NOT re-exported from the top-level
// barrel — they pull in browser-only globals (IndexedDB / File System
// Access API) and would block Node-side tooling that doesn't need them.
// Import them via the explicit subpaths:
//
//   import { IndexedDBPersistence } from '@s2d/document/persistence/indexeddb';
//   import { saveToFile, openFromFile } from '@s2d/document/persistence/file-system';
