import { defineConfig, type UserConfig } from 'vitest/config';

/**
 * Shared vitest config used by every `@s2d/*` package.
 *
 * Usage in a downstream package:
 *
 *   // packages/math/vitest.config.ts
 *   import { mergeConfig } from 'vitest/config';
 *   import shared from '@s2d/qa/vitest.shared';
 *
 *   export default mergeConfig(shared, {
 *     test: {
 *       coverage: { thresholds: { lines: 95 } },
 *     },
 *   });
 *
 * Or just re-export it directly when no overrides are needed:
 *
 *   export { default } from '@s2d/qa/vitest.shared';
 */
const base: UserConfig = defineConfig({
  test: {
    globals: false,
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/__tests__/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', '**/.tsup/**', '**/e2e/**'],
    reporters: process.env.CI ? ['default', 'junit'] : ['default'],
    outputFile: process.env.CI
      ? { junit: 'vitest-report/junit.xml' }
      : undefined,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      include: ['src/**/*.ts'],
      exclude: [
        'src/index.ts',
        'src/**/index.ts',
        'src/**/*.test.ts',
        'src/__tests__/**',
        'src/**/__tests__/**',
      ],
      thresholds: {
        lines: 85,
        functions: 85,
        statements: 85,
        branches: 80,
      },
    },
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});

export default base;
