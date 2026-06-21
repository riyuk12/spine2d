import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'bin/s2d-export.ts'],
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'es2022',
  treeshake: true,
  splitting: false,
  minify: false,
});
