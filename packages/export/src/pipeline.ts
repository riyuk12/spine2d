/**
 * Pipeline orchestrator.
 *
 * `runExport(document, options)` walks the bake stages in order, then
 * fans out per-target encoding. The bake stages are pure
 * `Document → Document` transforms and never touch the GPU. The
 * encode stages (atlas, scene, video, html) produce `ExportArtifact`s.
 *
 * Progress callback is invoked at each named milestone with a ratio
 * 0..1; the CLI prints these.
 */

import type { Document } from '@s2d/document';

import { resolveIkToFk } from './bake/resolve-ik.js';
import { quantizeAnimations } from './bake/quantize-animations.js';
import { dedupeDocument } from './bake/dedupe.js';
import { reindexDocument } from './bake/reindex.js';
import { exportAtlas } from './atlas-export.js';
import { exportScene } from './scene-export.js';
import { exportVideo } from './video-export.js';
import { exportHtml } from './html-export.js';
import { computeBudgetReport } from './budget.js';
import { getPreset } from './presets.js';
import type {
  ExportArtifact,
  ExportOptions,
  ExportReport,
  ExportTarget,
} from './types.js';

const PROGRESS_STEPS = [
  'resolve-ik',
  'quantize',
  'dedupe',
  'reindex',
  'atlas',
  'scene',
  'video',
  'html',
  'budget',
] as const;
type Step = (typeof PROGRESS_STEPS)[number];

/** Orchestrate the full export pipeline. Returns the collected artifacts and report. */
export async function runExport(document: Document, options: ExportOptions): Promise<ExportReport> {
  const warnings: string[] = [];
  const artifacts: ExportArtifact[] = [];
  const preset = getPreset(options.preset);
  const totalSteps = PROGRESS_STEPS.length;
  let stepIdx = 0;
  const tick = (step: Step): void => {
    stepIdx++;
    options.onProgress?.(step, stepIdx / totalSteps);
  };

  // ── Bake ──────────────────────────────────────────────────────────────
  let baked = document;
  if (options.resolveIK !== false) {
    baked = resolveIkToFk(baked);
  }
  tick('resolve-ik');

  if (options.quantizeAnimations !== false) {
    baked = quantizeAnimations(baked, { tolerance: preset.keyframeTolerance });
  }
  tick('quantize');

  if (options.dedupe !== false) {
    const r = dedupeDocument(baked);
    baked = r.document;
    if (r.stats.meshesDropped + r.stats.bonesDropped + r.stats.slotsDropped + r.stats.animationsDropped > 0) {
      warnings.push(
        `dedupe: dropped ${r.stats.meshesDropped} mesh(es), ${r.stats.bonesDropped} bone(s), ${r.stats.slotsDropped} slot(s), ${r.stats.animationsDropped} animation(s)`,
      );
    }
  }
  tick('dedupe');

  if (options.reindex !== false) {
    baked = reindexDocument(baked).document;
  }
  tick('reindex');

  // ── Encode atlas ──────────────────────────────────────────────────────
  const wantsAtlas = options.targets.some((t) => t.format === 's2d' || t.format === 'html');
  if (wantsAtlas) {
    try {
      const atlasResult = await exportAtlas({ assets: [] }, preset);
      if (atlasResult.artifact.sizeBytes > 0) artifacts.push(atlasResult.artifact);
      warnings.push(...atlasResult.warnings);
    } catch (e) {
      warnings.push(`atlas export failed: ${(e as Error).message}`);
    }
  }
  tick('atlas');

  // ── Encode scene ──────────────────────────────────────────────────────
  let sceneBytes: Uint8Array | null = null;
  if (options.targets.some((t) => t.format === 's2d') || options.targets.some((t) => t.format === 'html')) {
    try {
      const sceneResult = exportScene(baked);
      artifacts.push(sceneResult.artifact);
      sceneBytes = sceneResult.artifact.data;
      for (const w of sceneResult.warnings) warnings.push(`scene: [${w.code}] ${w.message}`);
    } catch (e) {
      warnings.push(`scene export failed: ${(e as Error).message}`);
    }
  }
  tick('scene');

  // ── Encode video / png-seq / gif ──────────────────────────────────────
  const videoTargets = options.targets.filter((t): t is ExportTarget & { format: 'mp4' | 'webm' | 'gif' | 'png-sequence' } => t.format === 'mp4' || t.format === 'webm' || t.format === 'gif' || t.format === 'png-sequence');
  for (const t of videoTargets) {
    const targetPreset = t.preset ? getPreset(t.preset) : preset;
    const fps = options.fps ?? baked.meta.fps ?? 30;
    const canvas = options.canvasSize ?? { w: baked.meta.canvasWidth, h: baked.meta.canvasHeight };
    try {
      const videoInput: Parameters<typeof exportVideo>[0] = {
        document: baked,
        format: t.format,
        fps,
        width: canvas.w,
        height: canvas.h,
        bitrateKbps: targetPreset.videoBitrateKbps,
      };
      if (options.quality !== undefined) videoInput.quality = options.quality;
      if (options.onProgress) {
        videoInput.onProgress = (sub, ratio) =>
          options.onProgress?.(`video:${sub}`, ratio);
      }
      const result = await exportVideo(videoInput);
      for (const a of result.artifacts) artifacts.push(a);
      warnings.push(...result.warnings);
    } catch (e) {
      warnings.push(`${t.format} export failed: ${(e as Error).message}`);
    }
  }
  tick('video');

  // ── Encode HTML preview ───────────────────────────────────────────────
  const wantsHtml = options.targets.some((t) => t.format === 'html');
  if (wantsHtml) {
    if (!sceneBytes) {
      warnings.push('html export skipped: no scene bytes available');
    } else {
      const htmlOpts: Parameters<typeof exportHtml>[1] = {
        title: baked.meta.name,
        width: baked.meta.canvasWidth,
        height: baked.meta.canvasHeight,
      };
      const atlasArtifact = artifacts.find((a) => a.name.endsWith('.ktx2'));
      if (atlasArtifact) htmlOpts.atlasBytes = atlasArtifact.data;
      const r = exportHtml(sceneBytes, htmlOpts);
      artifacts.push(r.artifact);
    }
  }
  tick('html');

  // ── Budget ────────────────────────────────────────────────────────────
  const budgetReport = computeBudgetReport(artifacts);
  for (const w of budgetReport.warnings) warnings.push(`budget: ${w}`);
  tick('budget');

  return {
    artifacts,
    warnings,
    budgetReport,
  };
}
