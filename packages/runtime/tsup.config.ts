import { defineConfig } from 'tsup';

// Bundle workspace deps into the final artifact (this is the shippable embed).
// Tree-shake aggressively — `@s2d/skeleton`'s IK / constraints / editor.ts and
// `@s2d/skinning`'s auto-weight / brush code must not be reachable from Player.
//
// Size measurement (run after build):
//   gzip -c dist/index.js | wc -c            # core (WebGPU + WebGL2)
//   gzip -c dist/index-webgl2-only.js | wc -c # legacy fallback
//
// Target budget: <20KB gz core, <12KB gz webgl2-only.
export default defineConfig([
  {
    entry: {
      index: 'src/index.ts',
      'index-webgl2-only': 'src/index-webgl2-only.ts',
      headless: 'src/headless.ts',
    },
    format: ['esm'],
    dts: true,
    sourcemap: true,
    clean: true,
    target: 'es2022',
    treeshake: { preset: 'smallest' },
    splitting: false,
    minify: 'terser',
    terserOptions: {
      compress: { passes: 3, pure_getters: true, unsafe_arrows: true },
      mangle: { properties: { regex: /^_/ } },
    },
    outDir: 'dist',
  },
  // UMD build of the main entry only. UMD output is exposed as global `S2D`.
  {
    entry: { 's2d.umd': 'src/index.ts' },
    format: ['iife'],
    globalName: 'S2D',
    dts: false,
    sourcemap: true,
    target: 'es2022',
    treeshake: { preset: 'smallest' },
    splitting: false,
    minify: 'terser',
    outDir: 'dist',
  },
]);
