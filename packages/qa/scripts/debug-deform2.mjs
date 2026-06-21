/**
 * Test: import → add bones → snapshot canvas → rotate bone → snapshot again
 *       → compare pixels. If they differ, deformation works.
 */
import { chromium } from '@playwright/test';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ASSET = resolve(here, '..', 'e2e', 'fixtures', 'user-asset.png');

const browser = await chromium.launch({
  args: [
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan',
    '--use-vulkan=swiftshader',
    '--use-gl=swiftshader',
  ],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));

await page.goto('http://127.0.0.1:5173/');
await page.waitForTimeout(500);
await page.evaluate(() => {
  void import('/src/adapters/singleton.ts').then((m) => (window.__store = m.getAdapterSingleton().store));
});
await page.waitForTimeout(500);

const [chooser] = await Promise.all([
  page.waitForEvent('filechooser', { timeout: 5000 }),
  (async () => {
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('menuitem', { name: /Import Asset/i }).click();
  })(),
]);
await chooser.setFiles([ASSET]);
await page.waitForTimeout(2000);

// Add a child bone going to the lower-right of the image.
const { rootId, b2 } = await page.evaluate(async () => {
  const store = window.__store;
  const doc = store.getState();
  let rootId = null, cid = null;
  for (const c of Object.values(doc.collections)) {
    if (c.name !== 'Default' && c.rootBoneIds[0]) {
      rootId = c.rootBoneIds[0];
      cid = c.id;
      break;
    }
  }
  const m = await import('/@fs/Users/rajatbose/Desktop/spine2d/packages/document/src/index.ts');
  const b2 = m.newId();
  store.dispatch(m.addBone({ id: b2, name: 'bone2', parentId: rootId, collectionId: cid, length: 300,
    bind: { position: [400, 600], rotation: 0, scale: [1, 1], shear: [0, 0] } }));
  return { rootId, b2 };
});
await page.waitForTimeout(2000); // let re-weight settle

// Snapshot 1: at bind pose
const canvas = page.locator('canvas').first();
const buf1 = await canvas.screenshot();
const { PNG } = await import('pngjs');
const png1 = PNG.sync.read(buf1);

// Rotate bone2 by 1 radian
await page.evaluate(async ({ b2 }) => {
  const store = window.__store;
  const m = await import('/@fs/Users/rajatbose/Desktop/spine2d/packages/document/src/index.ts');
  store.dispatch(m.setBoneTransform({ id: b2, bind: { rotation: 1 } }));
}, { b2 });
await page.waitForTimeout(800);

// Snapshot 2: bone2 rotated
const buf2 = await canvas.screenshot();
const png2 = PNG.sync.read(buf2);

// Compare pixel-by-pixel
let differ = 0, sameCount = 0;
const len = Math.min(png1.data.length, png2.data.length);
for (let i = 0; i < len; i += 4) {
  const dr = Math.abs(png1.data[i] - png2.data[i]);
  const dg = Math.abs(png1.data[i + 1] - png2.data[i + 1]);
  const db = Math.abs(png1.data[i + 2] - png2.data[i + 2]);
  if (dr > 10 || dg > 10 || db > 10) differ++;
  else sameCount++;
}
console.log(`\n=== Deformation test ===`);
console.log(`Canvas size: ${png1.width}x${png1.height}`);
console.log(`Pixels differ between bind and rotated: ${differ}`);
console.log(`Pixels same: ${sameCount}`);
console.log(`Ratio different: ${((differ / (differ + sameCount)) * 100).toFixed(1)}%`);
console.log(differ > 1000 ? 'DEFORMATION WORKS ✓' : 'NO DEFORMATION ✗');

console.log('\n=== Last 10 logs ===');
for (const l of logs.slice(-10)) console.log(l);

await browser.close();
