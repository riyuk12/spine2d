# `@s2d/qa` — Contract

Shared testing, golden-image, fuzz, and performance harness for the
spine2d monorepo. Every other `@s2d/*` package consumes this package
either as a `devDependency` (for tests) or via CLI in CI.

## Surface

| Sub-path                  | Purpose                                                |
| ------------------------- | ------------------------------------------------------ |
| `@s2d/qa`                 | Barrel — re-exports everything below                   |
| `@s2d/qa/golden`          | `diffImages`, `captureCanvas`, `assertImagesMatch`     |
| `@s2d/qa/perf`            | `runBench`, `generateScene`, `DEVICE_PROFILES`         |
| `@s2d/qa/fuzz`            | `generateFuzzScene`, `fuzzBatch`                       |
| `@s2d/qa/fixtures`        | `loadFixture`, `fixturesRoot`, `listFixtures`          |
| `@s2d/qa/vitest.shared`   | Shared Vitest config (default export)                  |
| `@s2d/qa/playwright.config` | Shared Playwright config (default export)            |
| `s2d-bench`               | CLI: run the perf suite and emit a JSON report         |
| `s2d-perf-gate`           | CLI: compare two reports and exit 1 on regression      |

## Consuming the shared Vitest config

Every package owns a tiny `vitest.config.ts` that defers to ours:

```ts
// packages/foo/vitest.config.ts
import { mergeConfig } from 'vitest/config';
import shared from '@s2d/qa/vitest.shared';

export default mergeConfig(shared, {
  test: {
    // Per-package overrides, e.g. higher coverage thresholds.
    coverage: { thresholds: { lines: 95, functions: 95, branches: 90 } },
  },
});
```

If no overrides are needed:

```ts
export { default } from '@s2d/qa/vitest.shared';
```

The shared config:

- Uses `node` env, `globals: false`, includes `src/**/*.test.ts`.
- Sets a baseline 85% coverage threshold (packages tighten as needed).
- Emits JUnit reports under CI for the GitHub Actions job summary.

## Writing a Playwright golden test

```ts
// packages/renderer/e2e/render-basic.spec.ts
import { test, expect } from '@playwright/test';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { captureCanvas, diffImages } from '@s2d/qa/golden';

test('renders a single textured quad', async ({ page }, testInfo) => {
  await page.goto('/__fixtures__/quad.html');

  const actual = await captureCanvas(page, '#stage');

  const goldenPath = `e2e/__goldens__/${testInfo.project.name}/quad.png`;
  if (process.env.UPDATE_GOLDENS) {
    await mkdir(dirname(goldenPath), { recursive: true });
    await writeFile(goldenPath, actual);
    return;
  }

  const expected = await readFile(goldenPath);
  const { mismatch, mismatchRatio, diff } = diffImages(actual, expected, {
    threshold: 0.1,
  });

  if (mismatchRatio > 0.001) {
    await testInfo.attach('diff.png', { body: diff, contentType: 'image/png' });
    await testInfo.attach('actual.png', { body: actual, contentType: 'image/png' });
    throw new Error(`Golden mismatch: ${mismatch}px (${(mismatchRatio * 100).toFixed(3)}%)`);
  }
});
```

Conventions:

- Goldens are stored per-project under `e2e/__goldens__/<project-name>/`.
- Diff PNGs are attached to the failing test so CI uploads them as artifacts.
- Update goldens with `UPDATE_GOLDENS=1 pnpm test:e2e` after verifying the change.

## How the perf gate works

1. CI runs `s2d-bench --out perf-results.json` on the perf job's runner.
2. The bench drives `runBench` with each `(device, scene)` combination
   from `DEVICE_PROFILES × CANONICAL_RUNGS` (1, 10, 100, 500 elements).
3. The resulting JSON is fed to `s2d-perf-gate`:

   ```bash
   s2d-perf-gate \
     --baseline packages/qa/baselines/main.json \
     --current  perf-results.json \
     --tolerance 0.05
   ```

4. The gate matches entries by `${deviceId}::${sceneName}` and flags any
   metric that regressed more than the tolerance (default **5 %**):
   - `cpuMs.{p50,p95,p99}` — lower is better
   - `gpuMs.{p50,p95,p99}` — lower is better
   - `totalMs.{p50,p95,p99}` — lower is better
   - `fps.{avg,min}` — higher is better
5. Exit code: `0` pass, `1` regression, `2` argument/IO error.

Baselines live in `packages/qa/baselines/<device-or-scenario>.json` and
are intentionally hand-updated — never auto-overwritten — so a regression
cannot silently move the bar.

## Fuzz tests

```ts
import { describe, it, expect } from 'vitest';
import { fuzzBatch } from '@s2d/qa/fuzz';
import { sampleAnimation } from '@s2d/animation';

describe('animation sampler — fuzz', () => {
  for (const scene of fuzzBatch(50, /*seed=*/ 1)) {
    it(`survives ${scene.name}`, () => {
      const pose = sampleAnimation(/* ... */);
      for (let i = 0; i < pose.length; i++) {
        expect(Number.isFinite(pose[i])).toBe(true);
      }
    });
  }
});
```

The seeds are deterministic — a failing seed can be replayed in isolation.

## Fixtures

Binary fixtures live in `<repo>/fixtures/`. The loader walks upward from
the call site to find `pnpm-workspace.yaml`, then resolves `./fixtures`.

```ts
import { loadFixture, loadFixtureArrayBuffer } from '@s2d/qa/fixtures';

const buf = await loadFixtureArrayBuffer('simple-character.s2d');
```

See `fixtures/README.md` for the canonical fixture set.
