/**
 * Atlas export — pack imported assets into a single KTX2-encoded texture
 * atlas. PLAN.md §16 step 4.
 *
 * Compression policy per quality preset:
 *   - mobile  → ASTC (small, fast on mobile GPUs)
 *   - desktop → UASTC (better quality, larger)
 *   - maximum → uncompressed RGBA (lossless, debug-friendly)
 *
 * The actual ASTC / UASTC encoder is provided by `@s2d/assets`'s
 * registrable `Ktx2Encoder` interface — when no encoder is registered,
 * `encodeKtx2` falls back to a passthrough container. We pass our preset
 * choice through as metadata so the editor's encoder wrapper can pick the
 * right WASM path.
 */

import { buildAtlas, encodeKtx2, type Atlas } from '@s2d/assets';
import type { ExportArtifact } from './types.js';
import type { AtlasCompression, QualityPreset } from './presets.js';

export interface AtlasExportInput {
  /** Imported assets from `@s2d/assets` (or test fixtures). */
  assets: Parameters<typeof buildAtlas>[0];
  /** Max bin size. */
  maxSize?: number;
}

export interface AtlasExportResult {
  artifact: ExportArtifact;
  atlas: Atlas | null;
  warnings: string[];
}

/**
 * Build and KTX2-encode an atlas, returning the bytes as a single export
 * artifact. When no encoder is registered the bytes are a passthrough
 * `KTX2[S2D!]` container — still valid for downstream tools but uncompressed.
 */
export async function exportAtlas(
  input: AtlasExportInput,
  preset: QualityPreset,
  filename = 'scene.ktx2',
): Promise<AtlasExportResult> {
  const warnings: string[] = [];
  const atlas = await buildAtlas(input.assets, input.maxSize ?? 2048);
  if (!atlas) {
    warnings.push('atlas packing failed — returning empty artifact');
    return {
      atlas: null,
      warnings,
      artifact: {
        name: filename,
        mimeType: 'image/ktx2',
        data: new Uint8Array(0),
        sizeBytes: 0,
      },
    };
  }

  // Attach the chosen compression mode for the registered encoder to read.
  // Cast through `unknown` to slot into atlas-encoder metadata.
  (atlas as unknown as { compression?: AtlasCompression }).compression = preset.atlas;
  if (preset.atlas === 'uncompressed') {
    warnings.push('atlas exported uncompressed — expect large size, use only for debug/maximum preset');
  }

  const bytes = await encodeKtx2(atlas);
  return {
    atlas,
    warnings,
    artifact: {
      name: filename,
      mimeType: 'image/ktx2',
      data: bytes,
      sizeBytes: bytes.byteLength,
    },
  };
}
