import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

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
for (const pkg of s2dPackages) {
  s2dAliases.push({
    find: `@s2d/${pkg}`,
    replacement: here(`../../packages/${pkg}/src/index.ts`),
  });
}

export default defineConfig({
  resolve: {
    alias: [{ find: '@', replacement: here('./src') }, ...s2dAliases],
  },
  test: {
    globals: false,
    environment: 'jsdom',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'src/__tests__/**/*.test.ts'],
  },
});
