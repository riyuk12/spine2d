/**
 * Connects to the running dev server, imports red-square.png, then inspects:
 *   - the document state (collections, slots, meshes, asset bitmaps)
 *   - whether the renderer received DrawCommands
 *   - canvas pixel content (any non-clear pixels?)
 */
import { chromium } from '@playwright/test';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const RED = resolve(here, '..', 'e2e', 'fixtures', 'red-square.png');

const browser = await chromium.launch({
  args: [
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan',
    '--use-vulkan=swiftshader',
    '--use-gl=swiftshader',
    '--enable-features=WebGPU',
  ],
});
const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const page = await ctx.newPage();

const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

await page.goto('http://127.0.0.1:5173/');
await page.waitForTimeout(800);

// Intercept renderer draw calls via monkeypatch BEFORE import.
await page.evaluate(() => {
  const w = window;
  w.__draws = [];
  const orig = window.requestAnimationFrame;
});

// Import
const [chooser] = await Promise.all([
  page.waitForEvent('filechooser', { timeout: 5000 }),
  (async () => {
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('menuitem', { name: /Import Asset/i }).click();
  })(),
]);
await chooser.setFiles([RED]);
await page.waitForTimeout(2000);

// Inspect doc + scene state
const state = await page.evaluate(() => {
  const w = window;
  const adapter = w.__s2d_listCollectionIds ? null : null;
  // Hand-walk the document via the test seam.
  const ids = w.__s2d_listCollectionIds?.() ?? [];
  const out = { collections: [], canvases: [] };

  // Get store reference from importing the singleton (best-effort hacky path).
  // We'll just rely on test seams for the high-level info.
  out.activeCollectionId = w.__s2d_getActiveCollectionId?.();
  out.playhead = w.__s2d_getPlayhead?.();
  for (const id of ids) {
    out.collections.push({
      id,
      visible: w.__s2d_getCollectionVisible?.(id),
    });
  }

  // Inspect canvases
  for (const c of document.querySelectorAll('canvas')) {
    const rect = c.getBoundingClientRect();
    out.canvases.push({
      w: c.width, h: c.height,
      cssW: rect.width, cssH: rect.height,
      x: rect.x, y: rect.y,
      contextType: (() => {
        // Can't getContext('2d') after WebGPU is initialised; just check attrs
        return Array.from(c.attributes).map(a => a.name).join(',');
      })(),
    });
  }
  return out;
});

console.log('=== State ===');
console.log(JSON.stringify(state, null, 2));

// Screenshot the canvas
const canvas = page.locator('canvas').first();
const buf = await canvas.screenshot();
const { PNG } = await import('pngjs');
const png = PNG.sync.read(buf);
let red = 0, nonClear = 0, dark = 0;
const clearR = 12, clearG = 13, clearB = 16;
const sample = new Map();
for (let i = 0; i < png.data.length; i += 4) {
  const r = png.data[i], g = png.data[i + 1], b = png.data[i + 2];
  if (r > 180 && g < 80 && b < 80) red++;
  // Non-clear = differs from canvas clear color
  if (Math.abs(r - clearR) > 5 || Math.abs(g - clearG) > 5 || Math.abs(b - clearB) > 5) {
    nonClear++;
  }
  if (r < 40 && g < 40 && b < 40 && (r !== clearR || g !== clearG || b !== clearB)) dark++;
  const key = `${Math.round(r/30)*30},${Math.round(g/30)*30},${Math.round(b/30)*30}`;
  sample.set(key, (sample.get(key) || 0) + 1);
}
console.log('\n=== Canvas pixel histogram ===');
console.log(`Canvas size: ${png.width}x${png.height} = ${png.width * png.height} px`);
console.log(`Red pixels: ${red}`);
console.log(`Non-clear-color pixels: ${nonClear}`);
console.log(`Dark (but not clear) pixels: ${dark}`);
console.log('Top color buckets (binned to 30s):');
for (const [k, v] of [...sample.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
  console.log(`  rgb~(${k})  count=${v}`);
}

console.log('\n=== Recent console logs (last 30) ===');
for (const l of logs.slice(-30)) console.log(l);

await browser.close();
