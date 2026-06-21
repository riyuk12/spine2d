import { defineConfig } from 'tsup';

export default defineConfig({
  entry: [
    'src/index.ts',
    'src/golden/index.ts',
    'src/perf/index.ts',
    'src/fuzz/index.ts',
    'src/fixtures/index.ts',
    'src/ci/perf-gate.ts',
  ],
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'es2022',
  platform: 'node',
  treeshake: true,
  splitting: false,
  minify: false,
  shims: false,
});
