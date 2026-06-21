import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import {
  gotoEditor,
  importAssetViaInput,
  waitForImportResult,
} from './helpers';

const here = dirname(fileURLToPath(import.meta.url));
const RED_SQUARE = resolve(here, 'fixtures', 'red-square.png');

test.describe('asset import', () => {
  test('red-square.png imports via File → Import Asset…', async ({ page }) => {
    await gotoEditor(page);
    const resultPromise = waitForImportResult(page);
    await importAssetViaInput(page, RED_SQUARE);
    const result = await resultPromise;
    expect(result, 'editor must log [adapter] importFile result').not.toBeNull();
    expect(result?.errors ?? []).toEqual([]);
    expect(result?.count).toBe(1);
    await expect(page.getByText('red-square', { exact: false }).first()).toBeVisible({
      timeout: 5_000,
    });
  });

  test('imported image is visible in viewport (A3)', async ({ page }) => {
    await gotoEditor(page);
    await importAssetViaInput(page, RED_SQUARE);
    // Wait for the import + first WebGPU frame to settle.
    await page.waitForTimeout(1500);

    // WebGPU canvases can't be read via getContext('2d'). Sample via a
    // Playwright canvas screenshot + pngjs.
    const canvas = page.locator('canvas').first();
    await canvas.waitFor({ state: 'visible' });
    const buf = await canvas.screenshot();
    const { PNG } = await import('pngjs');
    const png = PNG.sync.read(buf);
    let redish = 0;
    for (let i = 0; i < png.data.length; i += 4) {
      const r = png.data[i] ?? 0;
      const g = png.data[i + 1] ?? 0;
      const b = png.data[i + 2] ?? 0;
      const a = png.data[i + 3] ?? 0;
      if (a > 100 && r > 180 && g < 80 && b < 80) redish++;
    }
    expect(redish, 'viewport canvas should contain red-square pixels').toBeGreaterThan(50);
  });
});
