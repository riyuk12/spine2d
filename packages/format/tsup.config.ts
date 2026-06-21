import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'bin/s2d-validate.ts'],
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'es2022',
  treeshake: true,
  splitting: false,
  minify: false,
  outDir: 'dist',
});
