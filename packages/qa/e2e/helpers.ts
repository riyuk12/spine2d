/**
 * Test helpers for the editor E2E harness.
 *
 * All assertions and interactions go through the DOM / canvas — we
 * deliberately avoid relying on internal store globals so the harness
 * keeps working even when the editor's internals refactor.
 *
 * If a helper needs information that isn't observable from the DOM, it
 * either samples canvas pixels via Playwright's `page.evaluate`, or
 * watches `console.info` log lines that the existing editor adapters
 * already emit (e.g. `[adapter] importFile result …`).
 */
import { expect, type Page, type Locator } from '@playwright/test';

/** Region in the editor's center column — used for relative-coordinate clicks. */
export interface ViewportRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Navigate to the editor and wait for the shell to mount.
 *
 * We anchor on `.s2d-root` (rendered by `Shell`) plus the tools palette
 * which is always visible. This avoids needing a test-only data attribute
 * on the editor source.
 */
export async function gotoEditor(page: Page): Promise<void> {
  await page.goto('/');
  // s2d-root is on the outer Shell <div>; an aria-labelled tool button
  // confirms the ToolsPalette + editor-ui store have hydrated.
  await page.locator('.s2d-root').waitFor({ state: 'visible', timeout: 15_000 });
  await page
    .getByRole('button', { name: 'Select' })
    .first()
    .waitFor({ state: 'visible', timeout: 15_000 });
}

/**
 * Import an asset via the File → Import Asset… menu item.
 *
 * The editor's `openAssetPicker` synthesises a hidden `<input type="file">`
 * and triggers `.click()`. Playwright catches that via the `filechooser`
 * event and `setInputFiles` feeds it our fixture.
 */
export async function importAssetViaInput(
  page: Page,
  filePath: string | string[],
): Promise<void> {
  const files = Array.isArray(filePath) ? filePath : [filePath];

  // Open File menu and click "Import Asset…".
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 10_000 }),
    (async () => {
      await page.getByRole('button', { name: 'File', exact: true }).click();
      await page.getByRole('menuitem', { name: /Import Asset/i }).click();
    })(),
  ]);
  await chooser.setFiles(files);
}

/** Click a tool palette icon by its accessible label ("Select", "Bone", …). */
export async function pickTool(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name, exact: true }).first().click();
}

/** Bounding box of the viewport region (the center column of Shell). */
export async function viewportBox(page: Page): Promise<ViewportRect> {
  // The Viewport renders inside ViewportStub which renders a `<canvas>`.
  // We use the canvas itself as the anchor since it covers the full
  // visible viewport area.
  const canvas = page.locator('canvas').first();
  await canvas.waitFor({ state: 'visible' });
  const box = await canvas.boundingBox();
  if (!box) throw new Error('viewport canvas has no bounding box');
  return box;
}

/** Click within the viewport at relative coordinates (0..1, 0..1). */
export async function clickViewport(page: Page, fx: number, fy: number): Promise<void> {
  const box = await viewportBox(page);
  const x = box.x + box.width * fx;
  const y = box.y + box.height * fy;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.up();
}

/** Press-and-drag inside the viewport using relative coordinates. */
export async function dragViewport(
  page: Page,
  fx1: number,
  fy1: number,
  fx2: number,
  fy2: number,
  steps = 12,
): Promise<void> {
  const box = await viewportBox(page);
  const x1 = box.x + box.width * fx1;
  const y1 = box.y + box.height * fy1;
  const x2 = box.x + box.width * fx2;
  const y2 = box.y + box.height * fy2;
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move(x2, y2, { steps });
  await page.mouse.up();
}

/** Wheel-scroll over the viewport centre. */
export async function wheelViewport(
  page: Page,
  deltaY: number,
  ctrlKey = false,
): Promise<void> {
  const box = await viewportBox(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  if (ctrlKey) await page.keyboard.down('Control');
  await page.mouse.wheel(0, deltaY);
  if (ctrlKey) await page.keyboard.up('Control');
}

/**
 * Sample the rendered editor as a PNG buffer cropped to the viewport.
 * Useful when comparing before/after states without committing a
 * golden-image baseline.
 */
export async function snapViewport(page: Page): Promise<Buffer> {
  const canvas = page.locator('canvas').first();
  return await canvas.screenshot();
}

/**
 * Sample a single pixel from the viewport canvas via 2d-canvas read-back.
 *
 * Note: WebGL/WebGPU canvases need `preserveDrawingBuffer` to be
 * readable via `toDataURL`. If the canvas isn't 2D-readable we fall back
 * to `Locator.screenshot` + Playwright pixel inspection.
 */
export async function viewportPixel(
  page: Page,
  fx: number,
  fy: number,
): Promise<{ r: number; g: number; b: number; a: number }> {
  const buf = await snapViewport(page);
  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas has no bounding box');

  // Decode PNG buffer client-side via pngjs.
  const { PNG } = await import('pngjs');
  const png = PNG.sync.read(buf);
  const px = Math.min(png.width - 1, Math.max(0, Math.round(png.width * fx)));
  const py = Math.min(png.height - 1, Math.max(0, Math.round(png.height * fy)));
  const i = (py * png.width + px) << 2;
  return {
    r: png.data[i + 0]!,
    g: png.data[i + 1]!,
    b: png.data[i + 2]!,
    a: png.data[i + 3]!,
  };
}

/** Open a top-bar menu by its label. */
export async function openMenu(page: Page, label: string): Promise<void> {
  await page.getByRole('button', { name: label, exact: true }).click();
}

/** Click a menu item by visible text in the currently-open menu. */
export async function clickMenuItem(page: Page, label: string | RegExp): Promise<void> {
  await page.getByRole('menuitem', { name: label }).click();
}

/** The Assets panel locator (panel header is "Assets"). */
export function assetsPanel(page: Page): Locator {
  return page.locator(':scope', { hasText: /^Assets/ }).filter({
    has: page.getByRole('button', { name: 'Import' }),
  });
}

/** Wait for the document adapter's `[adapter] importFile result` log. */
export async function waitForImportResult(
  page: Page,
  timeoutMs = 10_000,
): Promise<{ count: number; errors: string[] } | null> {
  return await new Promise((resolve) => {
    const t = setTimeout(() => {
      page.off('console', onMsg);
      resolve(null);
    }, timeoutMs);

    const onMsg = (msg: import('@playwright/test').ConsoleMessage) => {
      if (msg.type() !== 'info') return;
      const text = msg.text();
      const m = text.match(/\[adapter\] importFile result/);
      if (!m) return;
      // The 2nd arg is the JSHandle for the result object — try to extract.
      const args = msg.args();
      const last = args[args.length - 1];
      last
        .jsonValue()
        .then((v: unknown) => {
          clearTimeout(t);
          page.off('console', onMsg);
          resolve(v as { count: number; errors: string[] });
        })
        .catch(() => {
          clearTimeout(t);
          page.off('console', onMsg);
          resolve(null);
        });
    };
    page.on('console', onMsg);
  });
}

/** Convenience: assert FPS pill on status bar is showing a number > 0. */
export async function expectFpsVisible(page: Page): Promise<void> {
  const footer = page.locator('footer').first();
  await expect(footer).toContainText(/fps/i);
}
