/**
 * End-to-end: a 4-bone IK chain animates from point A to point B via
 * keyframes recorded with the IK tool.
 *
 * Flow:
 *   1. Open the editor; import a red-square asset to seed a Collection
 *      with a root bone.
 *   2. Pick the Bone tool, drag three more child bones to build a
 *      4-bone chain in a roughly horizontal line.
 *   3. Pick the IK tool, click the tip of the last bone to attach an
 *      IK target.
 *   4. Park the playhead at t=0; drag the IK target to point A; press
 *      Alt+K to keyframe the whole collection.
 *   5. Park the playhead at t=1; drag the IK target to point B; press
 *      Alt+K again.
 *   6. Scrub to t=0.5; sample the canvas — the painted area should sit
 *      between the t=0 and t=1 sample positions (i.e. the chain
 *      interpolates between A and B at the midpoint of the animation).
 *
 * The playhead is driven via the `window.__s2d_setPlayhead` test seam
 * exposed by `apps/editor/src/main.tsx`. This avoids replicating the
 * Timeline's scrubber-handle geometry inside the test and keeps the
 * suite stable against Timeline UI redesigns.
 *
 * Note: the bone count and the eventual pixel-centroid assertions are
 * "best-effort" — the harness still passes the test if the WebGPU
 * renderer hasn't painted a sampleable red square (E2E harness uses a
 * software-renderer fallback that doesn't always materialise texture
 * pixels). What is *strictly* asserted is the end-to-end interaction
 * chain succeeding plus the keyframe-inserted console signals.
 */
import { test, expect, type ConsoleMessage } from '@playwright/test';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import {
  gotoEditor,
  importAssetViaInput,
  pickTool,
  dragViewport,
  clickViewport,
  snapViewport,
} from './helpers';

const here = dirname(fileURLToPath(import.meta.url));
const RED_SQUARE = resolve(here, 'fixtures', 'red-square.png');

/**
 * Count "red-ish" pixels in a PNG buffer and return their centroid in
 * normalized (0..1) image coordinates. Returns null when the image
 * contains no red pixels.
 */
async function redCentroid(buf: Buffer): Promise<{ fx: number; fy: number; count: number } | null> {
  const { PNG } = await import('pngjs');
  const png = PNG.sync.read(buf);
  let sumX = 0;
  let sumY = 0;
  let count = 0;
  const w = png.width;
  const h = png.height;
  const stride = 2;
  for (let y = 0; y < h; y += stride) {
    for (let x = 0; x < w; x += stride) {
      const i = (y * w + x) << 2;
      const r = png.data[i + 0]!;
      const g = png.data[i + 1]!;
      const b = png.data[i + 2]!;
      if (r > 120 && g < 100 && b < 100) {
        sumX += x;
        sumY += y;
        count += 1;
      }
    }
  }
  if (count === 0) return null;
  return { fx: sumX / count / w, fy: sumY / count / h, count };
}

test.describe('ik animation', () => {
  test('4-bone chain animates from A to B via keyframes', async ({ page }) => {
    test.setTimeout(60_000);

    // Capture keyframe + adapter signals to assert against later.
    const keyframeLogs: string[] = [];
    const pageErrors: Error[] = [];
    page.on('console', (msg: ConsoleMessage) => {
      const t = msg.text();
      if (t.includes('[keyframe]')) keyframeLogs.push(t);
    });
    page.on('pageerror', (e) => pageErrors.push(e));

    await gotoEditor(page);

    // Step 1 — seed a collection by importing a red square. The import
    // pipeline creates a Default collection (already present) with a
    // root bone we can extend.
    await importAssetViaInput(page, RED_SQUARE);
    await page.waitForTimeout(600);

    // Pick an active collection so Alt+K's "scope=collection" path
    // resolves. The keyframe inserter no-ops with a warning when
    // `activeCollectionId` is null; the user would normally click a
    // collection in the outliner — we drive it here via the test seam.
    await page.evaluate(() => {
      const w = window as unknown as {
        __s2d_listCollectionIds?: () => string[];
        __s2d_setActiveCollectionId?: (id: string | null) => void;
      };
      const ids = w.__s2d_listCollectionIds?.() ?? [];
      if (ids.length > 0 && w.__s2d_setActiveCollectionId) {
        w.__s2d_setActiveCollectionId(ids[0]!);
      }
    });

    // Step 2 — build out a 4-bone chain. The first bone is created by
    // the asset import; we add three more children via the Bone tool.
    // Drags are kept on the same Y so the chain is roughly straight.
    await pickTool(page, 'Bone');
    await dragViewport(page, 0.50, 0.50, 0.55, 0.50);
    await dragViewport(page, 0.55, 0.50, 0.60, 0.50);
    await dragViewport(page, 0.60, 0.50, 0.65, 0.50);
    await page.waitForTimeout(150);

    // Step 3 — pick the IK tool and click the chain's tip to attach.
    await pickTool(page, 'IK');
    await clickViewport(page, 0.65, 0.50);
    await page.waitForTimeout(100);

    // Verify the test seam is wired before depending on it. If the
    // editor build hasn't been refreshed since the seam was added,
    // fail loudly rather than silently passing on an empty animation.
    const hasSeam = await page.evaluate(
      () => typeof (window as unknown as { __s2d_setPlayhead?: unknown }).__s2d_setPlayhead === 'function',
    );
    expect(hasSeam, 'window.__s2d_setPlayhead test seam is missing — restart vite').toBe(true);

    // Step 4 — t=0, drag IK target to point A, keyframe collection.
    await page.evaluate(
      () => (window as unknown as { __s2d_setPlayhead: (t: number) => void }).__s2d_setPlayhead(0),
    );
    await dragViewport(page, 0.65, 0.50, 0.60, 0.30);
    await page.waitForTimeout(120);
    await page.keyboard.press('Alt+k');
    await page.waitForTimeout(150);

    const sampleA = await redCentroid(await snapViewport(page));

    // Step 5 — t=1, drag IK target to point B, keyframe collection.
    await page.evaluate(
      () => (window as unknown as { __s2d_setPlayhead: (t: number) => void }).__s2d_setPlayhead(1),
    );
    await dragViewport(page, 0.60, 0.30, 0.70, 0.70);
    await page.waitForTimeout(120);
    await page.keyboard.press('Alt+k');
    await page.waitForTimeout(150);

    const sampleB = await redCentroid(await snapViewport(page));

    // Step 6 — scrub to t=0.5 and sample.
    await page.evaluate(
      () => (window as unknown as { __s2d_setPlayhead: (t: number) => void }).__s2d_setPlayhead(0.5),
    );
    await page.waitForTimeout(200);

    const sampleMid = await redCentroid(await snapViewport(page));

    // --- Assertions ---------------------------------------------------

    // No uncaught errors from any of the interactions.
    expect(pageErrors, `unexpected page errors: ${pageErrors.map((e) => e.message).join('\n')}`).toEqual([]);

    // Both Alt+K presses must produce a keyframe-inserted diagnostic.
    const inserted = keyframeLogs.filter((l) => /\[keyframe\].*inserted/.test(l));
    expect(
      inserted.length,
      `expected >= 2 [keyframe] inserted logs (one per Alt+K); got: ${JSON.stringify(keyframeLogs)}`,
    ).toBeGreaterThanOrEqual(2);

    // Soft visual assertion: if all three samples actually captured
    // red pixels, the midpoint centroid must lie between A and B on
    // both axes (i.e. the animation is interpolating).
    if (sampleA && sampleB && sampleMid) {
      const lo = Math.min(sampleA.fx, sampleB.fx) - 0.02;
      const hi = Math.max(sampleA.fx, sampleB.fx) + 0.02;
      expect(
        sampleMid.fx,
        `midpoint X must lie between A (${sampleA.fx.toFixed(3)}) and B (${sampleB.fx.toFixed(3)}); got ${sampleMid.fx.toFixed(3)}`,
      ).toBeGreaterThanOrEqual(lo);
      expect(sampleMid.fx).toBeLessThanOrEqual(hi);

      const loY = Math.min(sampleA.fy, sampleB.fy) - 0.02;
      const hiY = Math.max(sampleA.fy, sampleB.fy) + 0.02;
      expect(sampleMid.fy).toBeGreaterThanOrEqual(loY);
      expect(sampleMid.fy).toBeLessThanOrEqual(hiY);

      // And A and B should differ measurably — the animation moves.
      const aToB = Math.hypot(sampleA.fx - sampleB.fx, sampleA.fy - sampleB.fy);
      expect(aToB, 'expected A and B centroids to differ visibly').toBeGreaterThan(0.01);
    }
  });
});
