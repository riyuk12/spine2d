/**
 * One-off DOM inspector. Connects to the running dev server, imports a PNG,
 * then prints exactly where the image lives in the DOM tree.
 */
import { chromium } from '@playwright/test';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const RED = resolve(here, '..', 'e2e', 'fixtures', 'red-square.png');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));

await page.goto('http://127.0.0.1:5173/');
await page.waitForTimeout(800);

// Import via the file menu.
const [chooser] = await Promise.all([
  page.waitForEvent('filechooser', { timeout: 5000 }),
  (async () => {
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('menuitem', { name: /Import Asset/i }).click();
  })(),
]);
await chooser.setFiles([RED]);
await page.waitForTimeout(1500);

const report = await page.evaluate(() => {
  const out = { stack: [], imgInfo: [], canvases: [], doc: {} };

  // Find every layer that's absolutely positioned over the viewport area.
  const viewportContainer = document.querySelector('[data-slot-image-overlay], canvas[data-skinned-renderer]')?.closest('div');
  let parent = viewportContainer;
  while (parent && parent.tagName !== 'BODY') {
    out.stack.push({
      tag: parent.tagName,
      cls: parent.className,
      dataAttrs: Array.from(parent.attributes).filter(a => a.name.startsWith('data-')).map(a => `${a.name}=${a.value}`),
      style: parent.getAttribute('style')?.slice(0, 200) ?? null,
    });
    parent = parent.parentElement;
  }

  // Inspect slot overlay images.
  const slotImgs = document.querySelectorAll('[data-slot-image-overlay] img');
  for (const img of slotImgs) {
    const rect = img.getBoundingClientRect();
    out.imgInfo.push({
      src: img.src.slice(0, 80),
      width: img.width,
      height: img.height,
      rectX: rect.x,
      rectY: rect.y,
      rectW: rect.width,
      rectH: rect.height,
      style: img.getAttribute('style')?.slice(0, 300),
      visibility: getComputedStyle(img).visibility,
      display: getComputedStyle(img).display,
      opacity: getComputedStyle(img).opacity,
      complete: img.complete,
      natW: img.naturalWidth,
      natH: img.naturalHeight,
    });
  }

  // List canvases.
  for (const c of document.querySelectorAll('canvas')) {
    const r = c.getBoundingClientRect();
    out.canvases.push({
      dataAttrs: Array.from(c.attributes).filter(a => a.name.startsWith('data-')).map(a => a.name),
      width: c.width,
      height: c.height,
      cssW: r.width,
      cssH: r.height,
      x: r.x,
      y: r.y,
      style: c.getAttribute('style')?.slice(0, 200) ?? null,
    });
  }

  // Snapshot doc state.
  const w = window;
  if (w.__s2d_listCollectionIds) {
    const ids = w.__s2d_listCollectionIds();
    out.doc.collectionIds = ids;
    for (const id of ids) {
      const store = w.__s2d_getStore?.() ?? null;
      out.doc.activeCollectionId = w.__s2d_getActiveCollectionId?.();
    }
  }

  // Direct check: how many slot-overlay div+img pairs.
  out.slotOverlayPresent = !!document.querySelector('[data-slot-image-overlay]');
  out.slotOverlayChildren = document.querySelector('[data-slot-image-overlay]')?.children.length ?? 0;
  out.skinnedCanvasPresent = !!document.querySelector('[data-skinned-renderer]');
  return out;
});

console.log('=== Editor Layer Report ===');
console.log(JSON.stringify(report, null, 2));
console.log('\n=== Recent console logs (last 30) ===');
for (const l of logs.slice(-30)) console.log(l);

await browser.close();
