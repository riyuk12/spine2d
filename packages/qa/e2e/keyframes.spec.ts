import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { gotoEditor, importAssetViaInput, pickTool, dragViewport } from './helpers';

const here = dirname(fileURLToPath(import.meta.url));
const RED_SQUARE = resolve(here, 'fixtures', 'red-square.png');

test.describe('keyframes', () => {
  test('K hotkey adds a keyframe in the active collection', async ({ page }) => {
    // Capture the structured [keyframe] log emitted by insertKeyframes.ts.
    const keyframeLogs: string[] = [];
    page.on('console', (msg) => {
      const t = msg.text();
      if (t.includes('[keyframe]')) keyframeLogs.push(t);
    });

    await gotoEditor(page);
    // Import an image — this creates a Collection with a root bone, which
    // gives K a target.
    await importAssetViaInput(page, RED_SQUARE);
    await page.waitForTimeout(400);

    // Select the bone via the hierarchy (the imported collection's root).
    // Easier: switch to Pose tool then drag the bone to ensure it's selected.
    await pickTool(page, 'Pose');
    await dragViewport(page, 0.5, 0.5, 0.5, 0.55);
    await page.waitForTimeout(150);

    // K → insertKeyframes scope=bone (falls back to collection if no bone selected).
    await page.keyboard.press('k');
    await page.waitForTimeout(150);

    // Assert that the keyframe insertion path emitted its diagnostic.
    expect(
      keyframeLogs.some((l) => /\[keyframe\].*inserted/.test(l)),
      `expected a [keyframe] inserted log; got: ${JSON.stringify(keyframeLogs)}`,
    ).toBe(true);
  });
});
