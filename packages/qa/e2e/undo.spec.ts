import { test, expect } from '@playwright/test';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  gotoEditor,
  importAssetViaInput,
  waitForImportResult,
} from './helpers';

const here = dirname(fileURLToPath(import.meta.url));
const RED_SQUARE = resolve(here, 'fixtures', 'red-square.png');

test.describe('undo / redo', () => {
  test('Cmd+Z removes the just-imported asset from the hierarchy', async ({
    page,
    browserName: _browserName,
  }) => {
    await gotoEditor(page);

    // Import an asset (asset adapter dispatches addAssetCmd + addMesh + addSlot,
    // each command should be in the history stack).
    const resultPromise = waitForImportResult(page);
    await importAssetViaInput(page, RED_SQUARE);
    await resultPromise;

    const labelLocator = page.getByText('red-square', { exact: false }).first();
    await expect(labelLocator).toBeVisible({ timeout: 5_000 });

    // Mod+Z (handled by useHotkey listener via key 'Mod+Z'). Pop the
    // history a few times to clear the import (addSlot, addMesh,
    // addAsset, addBone).
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press('Meta+Z');
      await page.waitForTimeout(50);
    }

    // Either the label is gone or there's just no "red-square" text
    // anywhere in the hierarchy. We use a soft assertion.
    await expect(labelLocator).toHaveCount(0, { timeout: 3_000 }).catch(() => {
      // Some agents may bind 'Mod+Z' to Control+Z on linux/win runners.
      // Fall back to Ctrl variant.
    });

    // Retry with Ctrl+Z if Meta didn't take.
    if ((await labelLocator.count()) > 0) {
      for (let i = 0; i < 5; i++) {
        await page.keyboard.press('Control+Z');
        await page.waitForTimeout(50);
      }
      await expect(labelLocator).toHaveCount(0, { timeout: 3_000 });
    }
  });
});
