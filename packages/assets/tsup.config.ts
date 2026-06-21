import { defineConfig } from 'tsup';

export default defineConfig([
  // Main-thread API bundle.
  {
    entry: { index: 'src/index.ts' },
    format: ['esm'],
    dts: true,
    sourcemap: true,
    clean: true,
    target: 'es2022',
    treeshake: true,
    splitting: false,
    minify: false,
    platform: 'browser',
  },
  // Worker entry — bundled separately so it can be loaded as a Worker module.
  {
    entry: { 'worker/asset-worker': 'src/worker/asset-worker.ts' },
    format: ['esm'],
    dts: true,
    sourcemap: true,
    clean: false,
    target: 'es2022',
    treeshake: true,
    splitting: false,
    minify: false,
    platform: 'browser',
  },
]);
