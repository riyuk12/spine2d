import { test, expect } from '@playwright/test';
import { gotoEditor, wheelViewport } from './helpers';

test.describe('viewport zoom', () => {
  test('wheel scroll updates the zoom pill in the status bar', async ({ page }) => {
    await gotoEditor(page);

    const footer = page.locator('footer').first();

    // Capture initial zoom value.
    const initialZoomText = await footer.textContent();
    expect(initialZoomText).toMatch(/zoom/i);

    // Scroll up (zoom in).
    await wheelViewport(page, -600);
    await page.waitForTimeout(150);

    const afterZoomIn = await footer.textContent();
    expect(afterZoomIn).not.toBe(initialZoomText);

    // Scroll down (zoom out) — value should change again.
    await wheelViewport(page, 600);
    await page.waitForTimeout(150);

    const afterZoomOut = await footer.textContent();
    expect(afterZoomOut).not.toBe(afterZoomIn);
  });

  test('ctrl+wheel pinch-zoom is also accepted', async ({ page }) => {
    await gotoEditor(page);

    const footer = page.locator('footer').first();
    const before = await footer.textContent();

    await wheelViewport(page, -300, true);
    await page.waitForTimeout(150);

    const after = await footer.textContent();
    expect(after).not.toBe(before);
  });
});
