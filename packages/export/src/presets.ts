/**
 * Quality presets — each controls keyframe drop tolerance, atlas
 * compression mode, and video bitrate.
 *
 * Per PLAN.md §16: presets are surfaced in the editor's export modal and
 * map to opinionated defaults so the user only has to pick a slider, not
 * configure each subsystem.
 */

import type { ExportPresetName } from './types.js';

/** Atlas compression strategy. Maps to a flag on `@s2d/assets`'s encoder. */
export type AtlasCompression = 'astc' | 'uastc' | 'uncompressed';

export interface QualityPreset {
  /** Tolerance passed to `dropRedundantKeyframes` (per-component). */
  keyframeTolerance: number;
  /** Atlas compression mode. */
  atlas: AtlasCompression;
  /** Video bitrate (kbps) used by the video encoder stub. */
  videoBitrateKbps: number;
  /** Time delta in seconds between IK bake samples (lower = denser). */
  ikSampleStep: number;
  /** Hint passed to `serializeScene`; presently unused. */
  formatFlags: number;
}

export const MOBILE_PRESET: QualityPreset = {
  keyframeTolerance: 0.02, // aggressive — favors size
  atlas: 'astc',
  videoBitrateKbps: 1500,
  ikSampleStep: 1 / 30,
  formatFlags: 0,
};

export const DESKTOP_PRESET: QualityPreset = {
  keyframeTolerance: 0.005,
  atlas: 'uastc',
  videoBitrateKbps: 4000,
  ikSampleStep: 1 / 60,
  formatFlags: 0,
};

export const MAXIMUM_PRESET: QualityPreset = {
  keyframeTolerance: 0.0005, // near-lossless
  atlas: 'uncompressed',
  videoBitrateKbps: 12000,
  ikSampleStep: 1 / 120,
  formatFlags: 0,
};

const PRESETS: Record<ExportPresetName, QualityPreset> = {
  mobile: MOBILE_PRESET,
  desktop: DESKTOP_PRESET,
  maximum: MAXIMUM_PRESET,
};

export function getPreset(name: ExportPresetName | undefined): QualityPreset {
  if (!name) return DESKTOP_PRESET;
  const p = PRESETS[name];
  if (!p) throw new Error(`Unknown export preset: ${name}`);
  return p;
}
