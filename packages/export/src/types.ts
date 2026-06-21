/**
 * Public types for the `@s2d/export` package.
 *
 * The export pipeline consumes an authoring `Document` (owned by
 * `@s2d/document`) and produces zero or more `ExportArtifact`s alongside
 * a `BudgetReport`.
 *
 * See `CONTRACT.md` for the full flow and `presets.ts` for the built-in
 * quality presets.
 */

import type { Document } from '@s2d/document';

// ---------------------------------------------------------------------------
// Targets
// ---------------------------------------------------------------------------

/** Supported export formats. */
export type ExportFormat =
  | 's2d' // binary scene
  | 'mp4' // H.264 video
  | 'webm' // VP9 video
  | 'png-sequence' // per-frame PNGs
  | 'gif' // animated gif
  | 'html'; // standalone embeddable HTML preview

/** Built-in quality preset names. */
export type ExportPresetName = 'mobile' | 'desktop' | 'maximum';

export interface ExportTarget {
  format: ExportFormat;
  /** Optional override of the global preset for this single target. */
  preset?: ExportPresetName;
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface ExportSize {
  w: number;
  h: number;
}

export interface ExportOptions {
  /** One or more output targets — each produces at least one artifact. */
  targets: ExportTarget[];
  /** Frames-per-second for time-sampled outputs (video, png-seq). Defaults to document.meta.fps or 30. */
  fps?: number;
  /** 0..1 quality knob; presets supply sensible defaults if omitted. */
  quality?: number;
  /** Output canvas size for video/png. Defaults to document.meta canvas size. */
  canvasSize?: ExportSize;
  /** Whether to bake IK constraints to FK keyframes (default true). */
  resolveIK?: boolean;
  /** Whether to drop redundant keyframes (default true). */
  quantizeAnimations?: boolean;
  /** Whether to dedupe meshes/animations/bones (default true). */
  dedupe?: boolean;
  /** Whether to reindex entities by usage frequency (default true). */
  reindex?: boolean;
  /** Global preset; per-target preset overrides. */
  preset?: ExportPresetName;
  /** Optional progress callback invoked by the orchestrator. */
  onProgress?: (step: string, ratio: number) => void;
}

// ---------------------------------------------------------------------------
// Artifacts
// ---------------------------------------------------------------------------

export interface ExportArtifact {
  /** Logical filename, e.g. "scene.s2d". */
  name: string;
  /** Standard MIME type (e.g. "application/octet-stream" for .s2d). */
  mimeType: string;
  /** Raw bytes. */
  data: Uint8Array;
  /** Convenience: same as `data.byteLength`. */
  sizeBytes: number;
}

// ---------------------------------------------------------------------------
// Budget
// ---------------------------------------------------------------------------

/**
 * Per-target byte budget. Values follow PLAN.md §0 success metrics.
 * `gzipped` is true if the budget refers to the gzipped size of the artifact.
 */
export interface BudgetTarget {
  name: string;
  /** Match against artifact filename or mime; first match wins. */
  pattern: RegExp;
  /** Maximum bytes. */
  maxBytes: number;
  /** If true, the report compares the gzipped size (approximated). */
  gzipped?: boolean;
}

export interface BudgetEntry {
  artifactName: string;
  targetName: string;
  actualBytes: number;
  maxBytes: number;
  overBy: number; // negative when within budget
  ok: boolean;
}

export interface BudgetReport {
  entries: BudgetEntry[];
  /** Sum of all artifact sizes. */
  totalBytes: number;
  /** Soft total cap (defaults to 3 MB per PLAN §0). */
  totalMaxBytes: number;
  totalOk: boolean;
  /** Free-form warnings (e.g. unbudgeted artifacts). */
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

export interface ExportReport {
  artifacts: ExportArtifact[];
  warnings: string[];
  budgetReport: BudgetReport;
}

// ---------------------------------------------------------------------------
// Re-export Document for convenience
// ---------------------------------------------------------------------------

export type { Document };
