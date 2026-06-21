import type { Page, Locator } from '@playwright/test';

export interface CaptureOptions {
  /** Wait this many frames after the canvas first paints before capturing. */
  settleFrames?: number;
  /** Time budget (ms) to wait for the canvas to be ready. Default 5000. */
  timeout?: number;
  /** Capture only the visible viewport intersection. Default false (full canvas). */
  clipToViewport?: boolean;
}

/**
 * Capture a canvas element (typed selector or Playwright Locator) as a PNG buffer.
 *
 * Routes through `canvas.toDataURL('image/png')` because Playwright's
 * `screenshot()` cannot capture WebGPU/WebGL contents in headless mode
 * deterministically across browsers. The buffer is suitable for `diffImages`.
 */
export async function captureCanvas(
  page: Page,
  selector: string | Locator,
  opts: CaptureOptions = {},
): Promise<Buffer> {
  const { settleFrames = 2, timeout = 5000 } = opts;

  const locator = typeof selector === 'string' ? page.locator(selector) : selector;
  await locator.waitFor({ state: 'visible', timeout });

  // Wait for a few rAF ticks so any first-frame upload settles.
  await page.evaluate(async (frames) => {
    for (let i = 0; i < frames; i++) {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
    }
  }, settleFrames);

  const dataUrl = await locator.evaluate((el: Element) => {
    if (!(el instanceof HTMLCanvasElement)) {
      throw new Error(`Element matched by selector is not a <canvas>`);
    }
    return el.toDataURL('image/png');
  });

  const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  return Buffer.from(base64, 'base64');
}

/**
 * Convenience helper for golden tests: capture and compare in one call.
 * The comparison itself lives in `image-diff.ts`; this just stages the
 * actual buffer.
 */
export async function captureForGolden(
  page: Page,
  selector: string | Locator,
  opts?: CaptureOptions,
): Promise<Buffer> {
  return captureCanvas(page, selector, opts);
}
