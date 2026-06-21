/**
 * Re-exports the real DocumentStore-backed adapter so existing imports
 * (`import { mockDocumentAdapter } from './mocks/adapters'`) keep working.
 * Despite the `mock*` names, these are the real adapters now.
 */

export type { DocumentAdapter, PlaybackAdapter } from '../adapters/documentAdapter';
export {
  documentAdapter as mockDocumentAdapter,
  playbackAdapter as mockPlaybackAdapter,
} from '../adapters/singleton';
