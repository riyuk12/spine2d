/**
 * E2E: importing an opaque red PNG should produce visible red pixels in the
 * WebGPU viewport canvas. Sampled via Playwright's `Locator.screenshot`,
 * then decoded client-side with pngjs.
 *
 * The WebGPU canvas can't be read by `getContext('2d').getImageData`, so we
 * go through a screenshot of the canvas region.
 */
import { test, expect } from '@playwright/test';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  gotoEditor,
  importAssetViaInput,
} from './helpers';

const here = dirname(fileURLToPath(import.meta.url));
const RED_SQUARE = resolve(here, 'fixtures', 'red-square.png');

test.describe('webgpu visible image', () => {
  test('imports a red PNG and renders red pixels through the WebGPU pipeline', async ({ page }) => {
    await gotoEditor(page);
    await importAssetViaInput(page, RED_SQUARE);

    // Wait for the canvas to have non-zero dimensions.
    const canvas = page.locator('canvas').first();
    await canvas.waitFor({ state: 'visible' });
    await page.waitForFunction(() => {
      const c = document.querySelector('canvas');
      return !!c && c.width > 0 && c.height > 0;
    }, { timeout: 10_000 });

    // Give the renderer + asset-pipeline a beat to settle the first frame.
    await page.waitForTimeout(1500);

    // Screenshot the canvas region; decode and look for red-ish pixels.
    const buf = await canvas.screenshot();
    const { PNG } = await import('pngjs');
    const png = PNG.sync.read(buf);
    const data = png.data;
    let redish = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const a = data[i + 3] ?? 0;
      if (a > 100 && r > 180 && g < 80 && b < 80) redish++;
    }
    expect(
      redish,
      'WebGPU viewport must show at least a handful of red pixels from the imported PNG',
    ).toBeGreaterThan(50);
  });
});
