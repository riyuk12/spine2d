/**
 * @s2d/qa — shared testing toolkit for the spine2d monorepo.
 *
 * Re-exports the golden image, perf, fuzz, and fixture helpers.
 * Other packages should consume the more specific sub-paths
 * (`@s2d/qa/golden`, `@s2d/qa/perf`, ...) when only one slice is needed.
 */

export * from './golden/index.js';
export * from './perf/index.js';
export * from './fuzz/index.js';
export * from './fixtures/index.js';
