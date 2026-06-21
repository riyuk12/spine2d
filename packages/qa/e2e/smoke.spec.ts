import { test, expect } from '@playwright/test';
import { gotoEditor, expectFpsVisible } from './helpers';

test.describe('editor smoke', () => {
  test('boots and shows shell chrome', async ({ page }) => {
    await gotoEditor(page);

    // Top bar / app name.
    await expect(page.getByText('spine2d', { exact: false })).toBeVisible();

    // Tools palette is visible (Select button is one of the buttons rendered).
    await expect(page.getByRole('button', { name: 'Select', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Bone', exact: true })).toBeVisible();

    // Viewport canvas mounts.
    await expect(page.locator('canvas').first()).toBeVisible();

    // Status bar exists and renders an fps pill.
    await expectFpsVisible(page);
  });

  test('top bar menus open', async ({ page }) => {
    await gotoEditor(page);

    await page.getByRole('button', { name: 'File', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: /New Project/i })).toBeVisible();
    // Close the menu.
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: 'View', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: /Toggle Inspector/i })).toBeVisible();
    await page.keyboard.press('Escape');
  });
});
