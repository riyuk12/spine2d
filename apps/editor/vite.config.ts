import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Order matters: most-specific (deepest) aliases first.
const s2dPackages = [
  'editor-ui',
  'document',
  'math',
  'animation',
  'skeleton',
  'mesh',
  'renderer',
  'skinning',
  'state-machine',
  'format',
  'assets',
  'viewport',
  'timeline',
  'runtime',
] as const;

type Alias = { find: string | RegExp; replacement: string };

const s2dAliases: Alias[] = [];
// theme.css special case
s2dAliases.push({
  find: '@s2d/editor-ui/theme.css',
  replacement: here('../../packages/editor-ui/src/theme/tokens.css'),
});
// subpath imports (e.g. '@s2d/document/persistence/indexeddb.js')
for (const pkg of s2dPackages) {
  s2dAliases.push({
    find: new RegExp(`^@s2d/${pkg}/(.*)\\.js$`),
    replacement: here(`../../packages/${pkg}/src/$1.ts`),
  });
  s2dAliases.push({
    find: new RegExp(`^@s2d/${pkg}/(.*)$`),
    replacement: here(`../../packages/${pkg}/src/$1`),
  });
}
// bare package imports
for (const pkg of s2dPackages) {
  s2dAliases.push({
    find: `@s2d/${pkg}`,
    replacement: here(`../../packages/${pkg}/src/index.ts`),
  });
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [{ find: '@', replacement: here('./src') }, ...s2dAliases],
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
