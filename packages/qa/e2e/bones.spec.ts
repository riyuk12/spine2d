import { test, expect } from '@playwright/test';
import { gotoEditor, pickTool, dragViewport } from './helpers';

test.describe('bone tool', () => {
  test(
    'drag in viewport creates a bone node in hierarchy (A2)',
    async ({ page }) => {
      // Un-skip once Agent A2 wires the Bone tool's drag handler to
      // dispatch addBone() against the document store. Today the
      // ToolsPalette switches `activeTool` but the Viewport's tool
      // handlers are stubs that don't mutate the document.
      await gotoEditor(page);
      await pickTool(page, 'Bone');

      // Drag a bone from (0.4, 0.5) to (0.6, 0.5) in viewport space.
      await dragViewport(page, 0.4, 0.5, 0.6, 0.5);

      // Expect at least one hierarchy node labelled "bone_*".
      await expect(
        page.getByText(/bone[_0-9]+/i).first(),
      ).toBeVisible({ timeout: 5_000 });
    },
  );

  test('Bone tool can be activated via hotkey', async ({ page }) => {
    await gotoEditor(page);

    // Status bar shows `tool: bone` after pressing B.
    await page.keyboard.press('b');

    const footer = page.locator('footer').first();
    await expect(footer).toContainText(/tool:\s*bone/i);
  });
});
