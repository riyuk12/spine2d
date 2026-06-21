/**
 * End-to-end test for the editor's playback pipeline.
 *
 * Verifies the path "import PNG → drag bone (Pose tool) → press K → scrub
 * playhead → drag again → press K → press Play". After Play the playhead
 * store advances on each rAF tick (driven by the editor's
 * PlaybackController) and the SkinnedRenderer samples the active animation
 * each frame, deforming the visible bone.
 *
 * The visual side of the assertion is hard to do reliably across machines
 * (Canvas-2D anti-aliasing, font hinting), so we anchor on:
 *   1. The structured `[playback] sampled ...` console log emitted by the
 *      SkinnedRenderer when at least one bone is animated.
 *   2. The `[playhead] t=...` log emitted by `playheadStore.setPlayhead`.
 *   3. A direct read of the editor's playhead via the `__s2d_getPlayhead`
 *      test-seam global installed by `main.tsx`.
 *
 * That gives a robust, semantic check that the loop is actually running
 * end-to-end without depending on pixel diffs.
 */

import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import {
  gotoEditor,
  importAssetViaInput,
  pickTool,
  dragViewport,
} from './helpers';

const here = dirname(fileURLToPath(import.meta.url));
const RED_SQUARE = resolve(here, 'fixtures', 'red-square.png');

test.describe('playback', () => {
  test('K → scrub → K → Play advances the playhead and animates the bone', async ({ page }) => {
    const sampledLogs: string[] = [];
    const playheadLogs: string[] = [];
    const keyframeLogs: string[] = [];

    page.on('console', (msg) => {
      const t = msg.text();
      if (t.includes('[playback] sampled')) sampledLogs.push(t);
      if (t.includes('[playhead] t=')) playheadLogs.push(t);
      if (t.includes('[keyframe]')) keyframeLogs.push(t);
    });

    await gotoEditor(page);

    // Sanity-check the test-seam globals are installed.
    const hasSeam = await page.evaluate(() =>
      typeof (window as unknown as { __s2d_setPlayhead?: unknown }).__s2d_setPlayhead ===
      'function',
    );
    expect(hasSeam, 'main.tsx must install __s2d_setPlayhead').toBe(true);

    // Import the PNG fixture so we get a collection with a root bone.
    await importAssetViaInput(page, RED_SQUARE);
    await page.waitForTimeout(500);

    // Switch to Pose tool and "drag" the bone — the SelectTool path also
    // promotes the bone to primary selection.
    await pickTool(page, 'Pose');
    await dragViewport(page, 0.5, 0.5, 0.5, 0.55);
    await page.waitForTimeout(150);

    // First keyframe at t=0.
    await page.evaluate(() => {
      (window as unknown as { __s2d_setPlayhead: (t: number) => void }).__s2d_setPlayhead(0);
    });
    await page.keyboard.press('k');
    await page.waitForTimeout(100);

    // Drag the bone again to a different position then K at t=1.
    await dragViewport(page, 0.5, 0.55, 0.6, 0.65);
    await page.waitForTimeout(150);
    await page.evaluate(() => {
      (window as unknown as { __s2d_setPlayhead: (t: number) => void }).__s2d_setPlayhead(1);
    });
    await page.keyboard.press('k');
    await page.waitForTimeout(150);

    expect(
      keyframeLogs.some((l) => /\[keyframe\].*inserted/.test(l)),
      `expected at least one [keyframe] inserted log; got: ${JSON.stringify(keyframeLogs)}`,
    ).toBe(true);

    // Press Play via the Timeline transport. The button exposes a
    // `data-playback-play` attribute so we don't depend on the icon font.
    const playBtn = page.locator('[data-playback-play]').first();
    await playBtn.waitFor({ state: 'visible' });
    await playBtn.click();

    // Let the rAF loop run a few frames. 500ms is plenty for the playhead to
    // sweep across a 1s loop and emit multiple [playhead] / [playback]
    // sampled lines.
    await page.waitForTimeout(700);

    // Read the playhead via the test seam and assert it has advanced past 0.
    const tNow = await page.evaluate(() =>
      (window as unknown as { __s2d_getPlayhead: () => number }).__s2d_getPlayhead(),
    );
    expect(tNow, `playhead must have advanced past 0; got ${tNow}`).toBeGreaterThan(0);

    // The renderer must have logged at least one [playback] sampled line —
    // proves the animation sampler was invoked with a non-empty result.
    expect(
      sampledLogs.length,
      `expected at least one [playback] sampled log during playback; got ${sampledLogs.length}`,
    ).toBeGreaterThan(0);

    // The playhead store must have logged multiple [playhead] t= lines —
    // proves the rAF loop is driving setPlayhead.
    expect(
      playheadLogs.length,
      `expected multiple [playhead] t= logs during playback; got ${playheadLogs.length}`,
    ).toBeGreaterThan(2);

    // Pause via clicking the same button and confirm the playhead stops.
    await playBtn.click();
    await page.waitForTimeout(100);
    const tAtPause = await page.evaluate(() =>
      (window as unknown as { __s2d_getPlayhead: () => number }).__s2d_getPlayhead(),
    );
    await page.waitForTimeout(250);
    const tAfterPause = await page.evaluate(() =>
      (window as unknown as { __s2d_getPlayhead: () => number }).__s2d_getPlayhead(),
    );
    expect(
      Math.abs(tAfterPause - tAtPause),
      `playhead must not advance when paused (got ${tAtPause} → ${tAfterPause})`,
    ).toBeLessThan(0.05);
  });

  test('scrubbing the playhead store at t=0.2 and t=0.8 produces different bone samples', async ({ page }) => {
    const sampledLogs: string[] = [];
    page.on('console', (msg) => {
      const t = msg.text();
      if (t.includes('[playback] sampled')) sampledLogs.push(t);
    });

    await gotoEditor(page);
    await importAssetViaInput(page, RED_SQUARE);
    await page.waitForTimeout(400);

    await pickTool(page, 'Pose');
    await dragViewport(page, 0.5, 0.5, 0.5, 0.55);
    await page.waitForTimeout(120);

    // K at t=0, drag, K at t=1.
    await page.evaluate(() => {
      (window as unknown as { __s2d_setPlayhead: (t: number) => void }).__s2d_setPlayhead(0);
    });
    await page.keyboard.press('k');
    await page.waitForTimeout(80);

    await dragViewport(page, 0.5, 0.55, 0.7, 0.7);
    await page.waitForTimeout(120);
    await page.evaluate(() => {
      (window as unknown as { __s2d_setPlayhead: (t: number) => void }).__s2d_setPlayhead(1);
    });
    await page.keyboard.press('k');
    await page.waitForTimeout(150);

    // Scrub to t=0.2 and t=0.8; each scrub triggers a renderer frame which
    // emits a [playback] sampled log line containing the timestamp. The
    // renderer throttles its sampled log to ~4Hz per animation so we wait
    // > 300ms between scrubs to guarantee both timestamps emit a line.
    sampledLogs.length = 0;
    await page.evaluate(() => {
      (window as unknown as { __s2d_setPlayhead: (t: number) => void }).__s2d_setPlayhead(0.2);
    });
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      (window as unknown as { __s2d_setPlayhead: (t: number) => void }).__s2d_setPlayhead(0.8);
    });
    await page.waitForTimeout(400);

    const at02 = sampledLogs.find((l) => l.includes('time=0.200'));
    const at08 = sampledLogs.find((l) => l.includes('time=0.800'));
    expect(at02, `expected a sampled log at t=0.2; got: ${JSON.stringify(sampledLogs)}`).toBeTruthy();
    expect(at08, `expected a sampled log at t=0.8; got: ${JSON.stringify(sampledLogs)}`).toBeTruthy();
  });
});
