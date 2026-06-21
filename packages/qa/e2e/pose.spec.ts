import { test, expect } from '@playwright/test';
import {
  gotoEditor,
  pickTool,
  dragViewport,
  snapViewport,
} from './helpers';

test.describe('pose tool', () => {
  test(
    'drag bone tip deforms viewport (A2 + A4)',
    async ({ page }) => {
      // Un-skip once:
      //   • Agent A2: Bone tool actually creates bones
      //   • Agent A4: Pose tool drags bone tips and re-renders
      await gotoEditor(page);

      // Create a bone first.
      await pickTool(page, 'Bone');
      await dragViewport(page, 0.45, 0.5, 0.55, 0.5);

      // Snapshot before pose change.
      const before = await snapViewport(page);

      // Switch to Pose tool and drag the bone's tip.
      await pickTool(page, 'Pose');
      await dragViewport(page, 0.55, 0.5, 0.55, 0.7);

      const after = await snapViewport(page);

      expect(after.length, 'screenshot must produce bytes').toBeGreaterThan(0);
      // Cheap "did something visually change" check; the visual baseline
      // assertion comes from `toHaveScreenshot` once a golden exists.
      expect(Buffer.compare(before, after)).not.toBe(0);
    },
  );

  test('Pose tool activates via P hotkey', async ({ page }) => {
    await gotoEditor(page);
    await page.keyboard.press('p');
    const footer = page.locator('footer').first();
    await expect(footer).toContainText(/tool:\s*pose/i);
  });
});
