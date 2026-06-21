import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright config for the spine2d editor E2E harness.
 *
 * Drives the real @s2d/editor Vite app in headless Chromium. The `webServer`
 * block boots Vite from `apps/editor` for you so tests can be run with a
 * single command:
 *
 *   pnpm --filter @s2d/qa e2e        # or `cd packages/qa && npm run e2e`
 *
 * Lower-level golden-image suites in other packages (renderer, runtime, …)
 * can either re-export this config and override `webServer`/`projects`,
 * or ship their own config file.
 */
export default defineConfig({
  testDir: './e2e',
  testIgnore: ['**/__goldens__/**', '**/fixtures/**'],
  globalSetup: './e2e/global-setup.ts',
  timeout: 60_000,
  expect: {
    // Visual-diff tolerance — fonts/AA / canvas readback can vary slightly.
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.02,
      animations: 'disabled',
      caret: 'hide',
    },
  },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'e2e-report', open: 'never' }],
  ],
  outputDir: 'playwright-artifacts',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: {
    command: 'npx vite',
    cwd: '../../apps/editor',
    url: 'http://127.0.0.1:5173/',
    reuseExistingServer: !process.env.CI,
    stdout: 'pipe',
    stderr: 'pipe',
    timeout: 120_000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        launchOptions: {
          args: [
            '--enable-unsafe-webgpu',
            '--enable-features=Vulkan',
            '--use-vulkan=swiftshader',
            '--use-gl=swiftshader',
            '--enable-features=WebGPU',
          ],
        },
      },
    },
  ],
});
