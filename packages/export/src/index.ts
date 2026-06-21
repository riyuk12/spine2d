/**
 * `@s2d/export` — Export pipeline for the spine2d motion-graphics editor.
 *
 * Public surface re-exported from sub-modules. See `CONTRACT.md` for the
 * full flow, presets, and budget targets.
 */

export type {
  BudgetEntry,
  BudgetReport,
  BudgetTarget,
  Document,
  ExportArtifact,
  ExportFormat,
  ExportOptions,
  ExportPresetName,
  ExportReport,
  ExportSize,
  ExportTarget,
} from './types.js';

// Bake stages
export { resolveIkToFk, type IkConstraintDoc, type ResolveIkOptions } from './bake/resolve-ik.js';
export { quantizeAnimations, type QuantizeOptions } from './bake/quantize-animations.js';
export { dedupeDocument, type DedupeResult, type DedupeStats } from './bake/dedupe.js';
export { reindexDocument, type ReindexResult } from './bake/reindex.js';

// Encoders
export { exportAtlas, type AtlasExportInput, type AtlasExportResult } from './atlas-export.js';
export {
  exportScene,
  documentToAuthoringScene,
  SceneExportError,
  type SceneExportResult,
} from './scene-export.js';
export { exportVideo, type VideoExportInput, type VideoExportResult } from './video-export.js';
export { exportHtml, type HtmlExportOptions, type HtmlExportResult } from './html-export.js';

// Budget
export {
  computeBudgetReport,
  formatBudgetReport,
  DEFAULT_BUDGETS,
  DEFAULT_TOTAL_BUDGET,
} from './budget.js';

// Presets
export {
  getPreset,
  MOBILE_PRESET,
  DESKTOP_PRESET,
  MAXIMUM_PRESET,
  type AtlasCompression,
  type QualityPreset,
} from './presets.js';

// Orchestrator
export { runExport } from './pipeline.js';
