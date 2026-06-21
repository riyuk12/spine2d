import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'es2022',
  treeshake: true,
  splitting: false,
  minify: false,
  // Shaders are imported as raw strings (see src/shaders/*.ts wrappers).
  loader: {
    '.wgsl': 'text',
  },
  // Keep workspace deps external so consumers can dedupe.
  external: ['@s2d/math'],
});
