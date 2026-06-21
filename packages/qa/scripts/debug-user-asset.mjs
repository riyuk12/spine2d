/**
 * Imports the user's actual asset and inspects the full state of the
 * WebGPU pipeline. Prints:
 *   - the document state (collection origin, slots, mesh vertex bounds)
 *   - the scene builder output (draw commands, atlas registration)
 *   - the camera state after auto-fit
 *   - canvas pixel histogram
 *   - all console messages
 */
import { chromium } from '@playwright/test';

const ASSET = '/tmp/user-asset.png';

const browser = await chromium.launch({
  args: [
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan',
    '--use-vulkan=swiftshader',
    '--use-gl=swiftshader',
    '--enable-features=WebGPU',
  ],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();

const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

await page.goto('http://127.0.0.1:5173/');
await page.waitForTimeout(800);

// Hand the store reference to window so we can introspect.
await page.evaluate(() => {
  void import('/src/adapters/singleton.ts').then((mod) => {
    window.__store = mod.getAdapterSingleton().store;
  });
  void import('/src/render/sceneBuilder.ts').then((mod) => {
    window.__sceneBuilder = mod;
  });
  void import('/src/render/cameraSingleton.ts').then((mod) => {
    window.__camera = mod;
  });
});
await page.waitForTimeout(500);

// Wait for the canvas to be there.
await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 10_000 });

// Import the asset.
const [chooser] = await Promise.all([
  page.waitForEvent('filechooser', { timeout: 5000 }),
  (async () => {
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('menuitem', { name: /Import Asset/i }).click();
  })(),
]);
await chooser.setFiles([ASSET]);

// Let the worker finish + frames settle.
await page.waitForTimeout(2500);

const state = await page.evaluate(() => {
  const w = window;
  const store = w.__store;
  if (!store) return { error: 'no store' };
  const doc = store.getState();

  // Collection bounds + slot info
  const colls = [];
  for (const cid of doc.collectionOrder) {
    const c = doc.collections[cid];
    if (!c) continue;
    const slots = c.slotIds.map((sid) => {
      const s = doc.slots[sid];
      if (!s) return null;
      const mesh = s.attachmentId ? doc.meshes[s.attachmentId] : null;
      const asset = mesh?.assetId ? doc.assets[mesh.assetId] : null;
      let bounds = null;
      if (mesh && mesh.vertices.length >= 2) {
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (let i = 0; i < mesh.vertices.length; i += 2) {
          const x = mesh.vertices[i], y = mesh.vertices[i + 1];
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
        bounds = { minX, minY, maxX, maxY };
      }
      return {
        id: s.id,
        name: s.name,
        color: s.color,
        boneId: s.boneId,
        attachmentId: s.attachmentId,
        meshVertCount: mesh ? mesh.vertices.length / 2 : 0,
        meshIndexCount: mesh?.indices.length ?? 0,
        meshBounds: bounds,
        assetName: asset?.name,
        assetW: asset?.width,
        assetH: asset?.height,
      };
    });
    const bones = [];
    for (const bid of c.rootBoneIds) {
      const b = doc.skeleton.bones[bid];
      if (b) bones.push({ id: b.id, name: b.name, length: b.length, parentId: b.parentId });
    }
    colls.push({
      id: c.id,
      name: c.name,
      origin: c.origin,
      visible: c.visible,
      slotIds: c.slotIds,
      rootBoneIds: c.rootBoneIds,
      slots,
      bones,
    });
  }

  // Camera
  const cam = w.__camera?.getCamera?.();

  // Canvas
  const c = document.querySelector('canvas');
  const canvasInfo = c ? {
    w: c.width, h: c.height,
    cssW: c.clientWidth, cssH: c.clientHeight,
  } : null;

  return { collections: colls, camera: cam, canvas: canvasInfo, activeCid: w.__s2d_getActiveCollectionId?.() };
});

console.log('=== Document state ===');
console.log(JSON.stringify(state, null, 2));

// Canvas pixel histogram.
const canvas = page.locator('canvas').first();
const buf = await canvas.screenshot();
const { PNG } = await import('pngjs');
const png = PNG.sync.read(buf);
const hist = new Map();
let nonClear = 0;
const cR = 12, cG = 13, cB = 16;
for (let i = 0; i < png.data.length; i += 4) {
  const r = png.data[i], g = png.data[i + 1], b = png.data[i + 2];
  if (Math.abs(r - cR) > 5 || Math.abs(g - cG) > 5 || Math.abs(b - cB) > 5) nonClear++;
  const key = `${Math.round(r / 40) * 40},${Math.round(g / 40) * 40},${Math.round(b / 40) * 40}`;
  hist.set(key, (hist.get(key) || 0) + 1);
}
console.log('\n=== Canvas pixels ===');
console.log(`Canvas: ${png.width}x${png.height} = ${png.width * png.height} px`);
console.log(`Non-clear-color pixels: ${nonClear}`);
console.log('Top 8 color buckets:');
for (const [k, v] of [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) {
  console.log(`  rgb~(${k})  count=${v}`);
}

console.log('\n=== Console logs (last 40) ===');
for (const l of logs.slice(-40)) console.log(l);

await browser.close();
