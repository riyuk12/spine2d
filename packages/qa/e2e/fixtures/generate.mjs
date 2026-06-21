/**
 * Generates the fixture PNGs used by the editor E2E suite.
 *
 * Run automatically before each `playwright test` invocation (see global
 * setup in `e2e/global-setup.ts`); also runnable directly:
 *
 *   node packages/qa/e2e/fixtures/generate.mjs
 *
 * Uses `pngjs` (already a devDep of @s2d/qa) so we don't need a browser
 * canvas — the output is deterministic across machines.
 */
import { PNG } from 'pngjs';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Write a `size × size` solid-color PNG to `outPath`.
 * @param {string} outPath
 * @param {number} size
 * @param {[number, number, number, number]} rgba
 */
function writeSolidPng(outPath, size, rgba) {
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) << 2;
      png.data[i + 0] = rgba[0];
      png.data[i + 1] = rgba[1];
      png.data[i + 2] = rgba[2];
      png.data[i + 3] = rgba[3];
    }
  }
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, PNG.sync.write(png));
}

writeSolidPng(resolve(here, 'red-square.png'), 64, [220, 30, 30, 255]);
writeSolidPng(resolve(here, 'blue-square.png'), 64, [30, 80, 220, 255]);

console.log('[fixtures] wrote red-square.png + blue-square.png');
