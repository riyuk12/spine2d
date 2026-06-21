/**
 * Inspect what happens to mesh weights when bones are added, and whether
 * the skin matrices reach non-identity when a bone is rotated.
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
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

await page.goto('http://127.0.0.1:5173/');
await page.waitForTimeout(500);
await page.evaluate(() => {
  void import('/src/adapters/singleton.ts').then((m) => (window.__store = m.getAdapterSingleton().store));
});
await page.waitForTimeout(500);

// Import the user's asset
const [chooser] = await Promise.all([
  page.waitForEvent('filechooser', { timeout: 5000 }),
  (async () => {
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('menuitem', { name: /Import Asset/i }).click();
  })(),
]);
await chooser.setFiles([ASSET]);
await page.waitForTimeout(2500);

// Check weights AFTER import — should be 100% on root anchor.
const before = await page.evaluate(() => {
  const doc = window.__store.getState();
  const cols = doc.collectionOrder.map((cid) => {
    const c = doc.collections[cid];
    if (!c) return null;
    if (c.slotIds.length === 0) return { id: cid, name: c.name, slots: 0 };
    const sid = c.slotIds[0];
    const slot = doc.slots[sid];
    const mesh = slot && slot.attachmentId ? doc.meshes[slot.attachmentId] : null;
    if (!mesh) return { id: cid, name: c.name, slots: c.slotIds.length, mesh: 'none' };
    const weights = mesh.weights;
    // Count how many bones are referenced in weights and the distribution
    const boneIdCounts = new Map();
    for (const vw of weights) {
      for (const bid of vw.boneIds) boneIdCounts.set(bid, (boneIdCounts.get(bid) || 0) + 1);
    }
    return {
      id: cid, name: c.name, slots: c.slotIds.length,
      meshVerts: mesh.vertices.length / 2,
      weightCount: weights.length,
      bonesReferenced: [...boneIdCounts.entries()].map(([id, count]) => {
        const bone = doc.skeleton.bones[id];
        return { id, name: bone?.name, count };
      }),
    };
  });
  return { collections: cols, totalBones: Object.keys(doc.skeleton.bones).length };
});
console.log('\n=== BEFORE adding bones ===');
console.log(JSON.stringify(before, null, 2));

// Add 3 child bones to the imported collection using direct dispatch
const addResult = await page.evaluate(() => {
  const store = window.__store;
  const doc = store.getState();
  // Find the imported (non-Default) collection's root bone
  let rootId = null, cid = null;
  for (const c of Object.values(doc.collections)) {
    if (c.name !== 'Default' && c.rootBoneIds[0]) {
      rootId = c.rootBoneIds[0];
      cid = c.id;
      break;
    }
  }
  if (!rootId) return { error: 'no imported collection' };
  return import('/@fs/Users/rajatbose/Desktop/spine2d/packages/document/src/index.ts').then(({ addBone, newId }) => {
    const b2 = newId();
    const b3 = newId();
    const b4 = newId();
    store.dispatch(addBone({ id: b2, name: 'bone2', parentId: rootId, collectionId: cid, length: 200,
      bind: { position: [200, 200], rotation: 0.4, scale: [1, 1], shear: [0, 0] } }));
    store.dispatch(addBone({ id: b3, name: 'bone3', parentId: b2, collectionId: cid, length: 200,
      bind: { position: [0, 200], rotation: 0.2, scale: [1, 1], shear: [0, 0] } }));
    store.dispatch(addBone({ id: b4, name: 'b4',    parentId: b3, collectionId: cid, length: 200,
      bind: { position: [0, 200], rotation: 0.0, scale: [1, 1], shear: [0, 0] } }));
    return { rootId, cid, addedBones: [b2, b3, b4] };
  });
});
console.log('\n=== Added bones ===', addResult);

// Wait for autoRemeshHook to re-weight.
await page.waitForTimeout(2000);

// Check weights again — should now reference multiple bones.
const after = await page.evaluate(() => {
  const doc = window.__store.getState();
  const cols = doc.collectionOrder.map((cid) => {
    const c = doc.collections[cid];
    if (!c) return null;
    if (c.slotIds.length === 0) return null;
    const sid = c.slotIds[0];
    const slot = doc.slots[sid];
    const mesh = slot && slot.attachmentId ? doc.meshes[slot.attachmentId] : null;
    if (!mesh) return null;
    const boneIdCounts = new Map();
    for (const vw of mesh.weights) {
      for (const bid of vw.boneIds) boneIdCounts.set(bid, (boneIdCounts.get(bid) || 0) + 1);
    }
    return {
      id: cid, name: c.name,
      bonesReferenced: [...boneIdCounts.entries()].map(([id, count]) => {
        const bone = doc.skeleton.bones[id];
        return { id, name: bone?.name, length: bone?.length, count };
      }),
    };
  }).filter(Boolean);
  return cols;
});
console.log('\n=== AFTER adding bones (weights should be distributed) ===');
console.log(JSON.stringify(after, null, 2));

console.log('\n=== Recent logs ===');
for (const l of logs.slice(-15)) console.log(l);

await browser.close();
