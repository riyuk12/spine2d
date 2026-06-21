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
    '@s2d/animation',
    '@s2d/document',
    '@s2d/editor-ui',
    '@s2d/math',
    '@tanstack/react-virtual',
  ],
  outDir: 'dist',
});
