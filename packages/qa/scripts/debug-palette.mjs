/**
 * Patch sceneBuilder to dump the bone palette values after rotation.
 */
import { chromium } from '@playwright/test';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ASSET = resolve(here, '..', 'e2e', 'fixtures', 'user-asset.png');

const browser = await chromium.launch({
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-gl=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', (m) => {
  const t = m.text();
  if (t.startsWith('[probe]')) console.log(t);
});

await page.goto('http://127.0.0.1:5173/');
await page.waitForTimeout(500);
await page.evaluate(() => {
  void Promise.all([
    import('/src/adapters/singleton.ts'),
    import('/src/render/sceneBuilder.ts'),
    import('/src/render/skinning.ts'),
  ]).then(([adapter, sb, sk]) => {
    window.__store = adapter.getAdapterSingleton().store;
    window.__sb = sb;
    window.__sk = sk;
  });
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

const setup = await page.evaluate(async () => {
  const store = window.__store;
  const doc = store.getState();
  let rootId = null, cid = null;
  for (const c of Object.values(doc.collections)) {
    if (c.name !== 'Default' && c.rootBoneIds[0]) { rootId = c.rootBoneIds[0]; cid = c.id; break; }
  }
  const m = await import('/@fs/Users/rajatbose/Desktop/spine2d/packages/document/src/index.ts');
  const b2 = m.newId();
  store.dispatch(m.addBone({ id: b2, name: 'bone2', parentId: rootId, collectionId: cid, length: 300,
    bind: { position: [200, 400], rotation: 0, scale: [1, 1], shear: [0, 0] } }));
  return { rootId, b2, cid };
});
await page.waitForTimeout(2000);

// Inspect before rotation
const before = await page.evaluate(({ cid }) => {
  const doc = window.__store.getState();
  const collection = doc.collections[cid];
  const bones = window.__sk.buildCollectionBones(collection, doc.skeleton.bones);
  const wm = window.__sk.computeBoneWorldMatrices(collection, bones, undefined);
  const out = {};
  for (const [id, m] of wm) {
    out[doc.skeleton.bones[id]?.name ?? id] = {
      a: m[0], b: m[1], c: m[3], d: m[4], tx: m[6], ty: m[7],
    };
  }
  return out;
}, { cid: setup.cid });
console.log('\n=== WORLD before rotation ===');
console.log(JSON.stringify(before, null, 2));

await page.evaluate(async ({ b2 }) => {
  const m = await import('/@fs/Users/rajatbose/Desktop/spine2d/packages/document/src/index.ts');
  window.__store.dispatch(m.setBoneTransform({ id: b2, bind: { rotation: 1.2 } }));
}, setup);
await page.waitForTimeout(500);

const after = await page.evaluate(({ cid }) => {
  const doc = window.__store.getState();
  const collection = doc.collections[cid];
  const bones = window.__sk.buildCollectionBones(collection, doc.skeleton.bones);
  const wm = window.__sk.computeBoneWorldMatrices(collection, bones, undefined);
  const out = {};
  for (const [id, m] of wm) {
    out[doc.skeleton.bones[id]?.name ?? id] = {
      a: m[0], b: m[1], c: m[3], d: m[4], tx: m[6], ty: m[7],
    };
  }
  // Bone in doc
  const b2bone = Object.values(doc.skeleton.bones).find(b => b.name === 'bone2');
  return { worlds: out, b2Rotation: b2bone?.bind.rotation };
}, { cid: setup.cid });
console.log('\n=== WORLD after rotation (bone2 should be rotated by 1.2 rad) ===');
console.log(JSON.stringify(after, null, 2));

// Build full scene to see palette
const sceneAfter = await page.evaluate(({ cid }) => {
  const sb = window.__sb;
  const doc = window.__store.getState();
  const viewProj = new Float32Array(16);
  viewProj[0] = 1; viewProj[5] = 1; viewProj[10] = 1; viewProj[15] = 1;
  // Capture bone palette by spying on setBoneMatrices
  // Workaround: call buildScene and we'll inspect _restPose + the renderer's palette
  const scene = sb.buildSceneFromDocument(doc, { viewProj, viewportWidth: 800, viewportHeight: 600, time: 0 });
  // Get the cached rest pose for this collection
  return { commandCount: scene.commandCount };
}, { cid: setup.cid });
console.log('\nScene after build:', sceneAfter);

await browser.close();
