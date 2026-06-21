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
  external: [
    'react',
    'react-dom',
    'react/jsx-runtime',
    '@s2d/renderer',
    '@s2d/document',
    '@s2d/skeleton',
    '@s2d/mesh',
    '@s2d/math',
    '@s2d/editor-ui',
  ],
  outDir: 'dist',
});
