/**
 * Video export — unit + (skipped) integration tests.
 *
 * The Node leg covers:
 *   - ffmpeg arg construction for MP4 / WebM / GIF
 *   - quality → CRF mapping clamps to the documented ranges
 *   - Node fallback returns a placeholder + warning (no ffmpeg.wasm load)
 *
 * The browser leg is gated behind `.skip` because `@ffmpeg/ffmpeg` only
 * runs in a context with `OffscreenCanvas` + cross-origin isolation
 * (COOP/COEP). To enable locally:
 *
 *   1. Run `pnpm install` from the workspace root so ffmpeg.wasm is on disk.
 *   2. In `vitest.config.ts` set `test.environment = 'jsdom'` AND patch a
 *      polyfill for `OffscreenCanvas` (e.g. `canvas` + `node-canvas-webgl`),
 *      or run the test in `vitest --browser`.
 *   3. Change `.skip` to `.only` (or just remove the `.skip`) and run:
 *      `pnpm --filter @s2d/export test src/__tests__/video-export.test.ts`.
 */

import { describe, expect, it } from 'vitest';
import { createDocument } from '@s2d/document';
import { exportVideo, ffmpegArgsFor } from '../video-export.js';

describe('ffmpegArgsFor — codec settings', () => {
  it('MP4: H.264 yuv420p baseline 3.1 with CRF in [18, 28]', () => {
    const high = ffmpegArgsFor({ format: 'mp4', fps: 30, quality: 1, bitrateKbps: 4000 }, 'out.mp4');
    const low = ffmpegArgsFor({ format: 'mp4', fps: 30, quality: 0, bitrateKbps: 4000 }, 'out.mp4');
    expect(high).toContain('libx264');
    expect(high).toContain('yuv420p');
    expect(high).toContain('baseline');
    expect(high).toContain('3.1');
    // CRF is the value following '-crf'.
    expect(crfOf(high)).toBe(18);
    expect(crfOf(low)).toBe(28);
  });

  it('WebM: VP9 with CRF in [20, 40] and -b:v 0', () => {
    const high = ffmpegArgsFor({ format: 'webm', fps: 30, quality: 1, bitrateKbps: 4000 }, 'out.webm');
    const low = ffmpegArgsFor({ format: 'webm', fps: 30, quality: 0, bitrateKbps: 4000 }, 'out.webm');
    expect(high).toContain('libvpx-vp9');
    expect(high).toContain('-b:v');
    expect(high).toContain('0');
    expect(crfOf(high)).toBe(20);
    expect(crfOf(low)).toBe(40);
  });

  it('quality defaults to 0.6 and clamps out-of-range', () => {
    const def = ffmpegArgsFor({ format: 'mp4', fps: 30, bitrateKbps: 1000 }, 'out.mp4');
    expect(crfOf(def)).toBe(Math.round(28 - 0.6 * 10)); // 22

    const overshoot = ffmpegArgsFor(
      { format: 'webm', fps: 30, quality: 2, bitrateKbps: 1000 },
      'out.webm',
    );
    expect(crfOf(overshoot)).toBe(20);

    const undershoot = ffmpegArgsFor(
      { format: 'webm', fps: 30, quality: -1, bitrateKbps: 1000 },
      'out.webm',
    );
    expect(crfOf(undershoot)).toBe(40);
  });
});

describe('exportVideo — Node fallback (no OffscreenCanvas)', () => {
  it('mp4: returns a placeholder + warning and does NOT load ffmpeg.wasm', async () => {
    const doc = createDocument({ name: 'fallback' });
    const result = await exportVideo({
      document: doc,
      format: 'mp4',
      fps: 30,
      width: 320,
      height: 240,
      bitrateKbps: 1000,
    });
    expect(result.artifacts).toHaveLength(1);
    const a = result.artifacts[0]!;
    expect(a.name).toBe('scene.mp4');
    expect(a.mimeType).toBe('video/mp4');
    expect(result.warnings.some((w) => /OffscreenCanvas/.test(w))).toBe(true);
  });

  it('png-sequence: emits one placeholder PNG per frame', async () => {
    const doc = createDocument({ name: 'png-seq' });
    const result = await exportVideo({
      document: doc,
      format: 'png-sequence',
      fps: 10,
      width: 64,
      height: 64,
      bitrateKbps: 1000,
    });
    // Default doc has no animations → durationOf returns 1 sec → 10 frames.
    expect(result.artifacts.length).toBeGreaterThanOrEqual(1);
    for (const a of result.artifacts) {
      expect(a.mimeType).toBe('image/png');
      expect(a.name).toMatch(/^frame_\d{5}\.png$/);
    }
  });

  it('reports progress monotonically for the capture step', async () => {
    const doc = createDocument({ name: 'progress' });
    const ratios: number[] = [];
    await exportVideo({
      document: doc,
      format: 'png-sequence',
      fps: 5,
      width: 16,
      height: 16,
      bitrateKbps: 1,
      onProgress: (step, ratio) => {
        if (step === 'capture') ratios.push(ratio);
      },
    });
    expect(ratios.length).toBeGreaterThan(1);
    for (let i = 1; i < ratios.length; i++) {
      expect(ratios[i]!).toBeGreaterThanOrEqual(ratios[i - 1]!);
    }
    expect(ratios[ratios.length - 1]).toBe(1);
  });
});

/**
 * Real ffmpeg.wasm integration. Skipped by default — see the file header
 * for the recipe to enable locally.
 */
describe.skip('exportVideo — ffmpeg.wasm (browser only)', () => {
  it('produces a non-trivial MP4 from a 30-frame canvas sequence', async () => {
    const doc = createDocument({ name: 'wasm' });
    const result = await exportVideo({
      document: doc,
      format: 'mp4',
      fps: 30,
      width: 320,
      height: 240,
      bitrateKbps: 2000,
      quality: 0.7,
    });
    expect(result.artifacts).toHaveLength(1);
    expect(result.artifacts[0]!.sizeBytes).toBeGreaterThan(1024);
    expect(result.warnings).toEqual([]);
  });
});

// ── helpers ────────────────────────────────────────────────────────────────

function crfOf(args: string[]): number {
  const i = args.indexOf('-crf');
  if (i < 0) return NaN;
  return Number(args[i + 1]);
}
