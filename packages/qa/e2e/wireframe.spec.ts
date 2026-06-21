/**
 * E2E coverage for the mesh wireframe overlay (View → Show Mesh Wireframe).
 *
 * We import a fixture PNG, then sample the SkinnedRenderer canvas to confirm
 * that wireframe-colored pixels show up. Toggling the overlay off via the
 * View menu should make those pixels disappear (or change). Toggling back on
 * brings them back.
 *
 * The wireframe stroke colour is `rgba(110, 123, 255, *)` — we look for any
 * pixel with a strong blue-purple bias matching that hue, which the red
 * fixture image itself never produces.
 */
import { test, expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import {
  gotoEditor,
  importAssetViaInput,
  openMenu,
  clickMenuItem,
} from './helpers';

const here = dirname(fileURLToPath(import.meta.url));
const RED_SQUARE = resolve(here, 'fixtures', 'red-square.png');

/**
 * Sample the editor canvases for any pixel matching the wireframe accent
 * colour. Accent is `rgba(110, 123, 255, …)`, so a "wireframe-ish" pixel is
 * one where blue dominates and red+green are roughly in the 80-180 range.
 *
 * We sample the full canvas (not random points) because the wireframe is
 * thin — random sampling can miss it.
 */
async function countWireframePixels(page: Page): Promise<number> {
  return await page.evaluate(() => {
    const canvases = Array.from(document.querySelectorAll('canvas'));
    let total = 0;
    for (const c of canvases) {
      if (c.width === 0 || c.height === 0) continue;
      const ctx = c.getContext('2d');
      if (!ctx) continue;
      try {
        const w = c.width;
        const h = c.height;
        const data = ctx.getImageData(0, 0, w, h).data;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i] ?? 0;
          const g = data[i + 1] ?? 0;
          const b = data[i + 2] ?? 0;
          const a = data[i + 3] ?? 0;
          // Wireframe accent rgba(110,123,255, ~0.55-0.95). Blue dominates,
          // and red+green are both moderately high but well below the red
          // fixture's saturated red.
          if (a > 50 && b > 150 && b > r + 30 && b > g + 30 && r < 200) {
            total++;
          }
        }
      } catch {
        // CORS-tainted canvas — skip.
      }
    }
    return total;
  });
}

test.describe('mesh wireframe overlay', () => {
  // The Canvas-2D wireframe overlay was removed when the editor moved
  // to a pure WebGPU render path. Wireframe is currently a no-op visually;
  // the toggle still exists in the View menu but doesn't render anything.
  // Skipping until the WebGPU wireframe pass lands.
  test.skip('toggle hides and re-shows wireframe pixels', async ({ page }) => {
    await gotoEditor(page);
    await importAssetViaInput(page, RED_SQUARE);
    // Give the renderer a moment to settle the textured + wireframe pass.
    await page.waitForTimeout(1200);

    // Default ON → expect wireframe-colored pixels.
    const beforeOff = await countWireframePixels(page);
    expect(
      beforeOff,
      'wireframe overlay should be visible by default after import',
    ).toBeGreaterThan(0);

    // Toggle off via View menu.
    await openMenu(page, 'View');
    await clickMenuItem(page, /Show Mesh Wireframe/i);
    await page.waitForTimeout(500);

    const whenOff = await countWireframePixels(page);
    // Off should have strictly fewer wireframe-coloured pixels than on. We
    // allow a small residual to be robust against the renderer's anti-alias
    // bleed where the red mesh borders the dark background.
    expect(whenOff).toBeLessThan(Math.max(1, Math.floor(beforeOff * 0.5)));

    // Toggle back on.
    await openMenu(page, 'View');
    await clickMenuItem(page, /Show Mesh Wireframe/i);
    await page.waitForTimeout(500);

    const whenOn = await countWireframePixels(page);
    expect(
      whenOn,
      'wireframe overlay should reappear after re-enabling',
    ).toBeGreaterThan(0);
  });
});
