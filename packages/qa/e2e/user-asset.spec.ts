/**
 * Verifies the user's actual asset renders through the WebGPU pipeline.
 * Distinct from `webgpu-visible.spec.ts` which tests a synthetic
 * red-square (no alpha) — this one tests an 848x1280 alpha-channel PNG.
 */
import { test, expect } from '@playwright/test';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gotoEditor, importAssetViaInput } from './helpers';

const here = dirname(fileURLToPath(import.meta.url));
const USER_ASSET = resolve(here, 'fixtures', 'user-asset.png');

test.describe('user asset rendering', () => {
  test('848x1280 alpha PNG imports and renders non-clear pixels', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => {
      const t = m.text();
      if (m.type() === 'error' || t.includes('Invalid Texture') || t.includes('device lost')) {
        errors.push(`[${m.type()}] ${t}`);
      }
    });
    page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));

    await gotoEditor(page);
    await importAssetViaInput(page, USER_ASSET);
    await page.waitForTimeout(2500);

    const canvas = page.locator('canvas').first();
    await canvas.waitFor({ state: 'visible' });

    const buf = await canvas.screenshot();
    const { PNG } = await import('pngjs');
    const png = PNG.sync.read(buf);

    let nonClear = 0;
    const cR = 12, cG = 13, cB = 16;
    for (let i = 0; i < png.data.length; i += 4) {
      const r = png.data[i] ?? 0;
      const g = png.data[i + 1] ?? 0;
      const b = png.data[i + 2] ?? 0;
      if (Math.abs(r - cR) > 8 || Math.abs(g - cG) > 8 || Math.abs(b - cB) > 8) nonClear++;
    }

    if (nonClear < 100) {
      console.log('=== WebGPU errors ===');
      for (const e of errors) console.log(e);
    }

    expect(
      nonClear,
      `expected the user PNG to produce non-clear pixels; got ${nonClear} of ${png.width * png.height}. Errors: ${errors.length}`,
    ).toBeGreaterThan(100);
  });
});
