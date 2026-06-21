# spine2d editor E2E harness

End-to-end browser tests that drive the real `@s2d/editor` Vite app
through headless Chromium. Playwright boots Vite for you via the
`webServer` block in `packages/qa/playwright.config.ts`, so no
external setup is needed beyond installing the browser binary once.

## One-time setup

```bash
cd packages/qa
npm run e2e:install       # downloads ~150MB of Chromium into ~/Library/Caches/ms-playwright
```

## Run locally

```bash
cd packages/qa
npm run e2e                # headless, full suite
npm run e2e:headed         # same, with a visible browser window
npm run e2e -- smoke       # only smoke.spec.ts
npm run e2e -- --debug     # step through with Playwright Inspector
```

The HTML report is written to `packages/qa/e2e-report/`; open
`e2e-report/index.html` after a run.

## What's covered

| Spec                 | Verifies                                              |
| -------------------- | ----------------------------------------------------- |
| `smoke.spec.ts`      | Shell mounts, tool palette, top bar menus, FPS pill. |
| `import.spec.ts`     | File → Import Asset… consumes the file chooser and the asset appears in Hierarchy. (Visual viewport check is skipped pending A3.) |
| `bones.spec.ts`      | Hotkey switches active tool. (Drag-to-create skipped pending A2.) |
| `pose.spec.ts`       | Hotkey activates Pose. (Bone deformation skipped pending A2 + A4.) |
| `keyframes.spec.ts`  | K hotkey inserts keyframe (skipped pending A5).      |
| `undo.spec.ts`       | Cmd/Ctrl+Z reverses an asset import.                 |
| `zoom.spec.ts`       | Wheel / pinch updates the zoom telemetry pill.       |

Tests that depend on features still landing are marked
`test.skip(…)` with the responsible agent (A2–A5) called out in the
test body. Un-skip when the feature lands.

## Updating screenshot baselines

The first time a `toHaveScreenshot()` assertion runs, Playwright
records the baseline alongside the spec. To regenerate after a
deliberate visual change:

```bash
cd packages/qa
npm run e2e:update-snapshots
```

Review the resulting PNG diffs in `packages/qa/e2e/__screenshots__/`
before committing.

`maxDiffPixelRatio` is set to `0.02` (2 %) globally to absorb
font-AA / GPU-readback variance.

## Debugging failures

* Playwright writes a video + trace for every failed test under
  `packages/qa/playwright-artifacts/`. Open the trace with:

  ```bash
  npx playwright show-trace packages/qa/playwright-artifacts/<test-name>/trace.zip
  ```
* For "tool didn't activate" / "menu didn't open" flakes, re-run the
  failing spec with `--headed --debug` and watch the actual editor.
* If Vite refuses to boot (port 5173 already used), kill the stale
  process — `reuseExistingServer` is on in dev so a hung Vite from a
  previous run will block startup.

## Fixtures

`fixtures/generate.mjs` writes deterministic PNGs (`red-square.png`,
`blue-square.png`) via `pngjs`. The Playwright `globalSetup` hook
runs it before every suite, so fixtures are guaranteed fresh and the
files themselves don't need to be checked in.

## CI

The `e2e` job in `.github/workflows/ci.yml` runs the same command
(`pnpm --filter @s2d/qa test:e2e`) inside Ubuntu after building all
workspace packages. Failures upload the HTML report + traces as
workflow artifacts.
