/**
 * Patch the sceneBuilder + WebGPU backend to log every frame's draw
 * commands and the skin matrix for the bone we're rotating.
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
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));

await page.goto('http://127.0.0.1:5173/');
await page.waitForTimeout(500);
await page.evaluate(() => {
  void import('/src/adapters/singleton.ts').then((m) => (window.__store = m.getAdapterSingleton().store));
  void import('/src/render/sceneBuilder.ts').then((m) => (window.__sb = m));
});
await page.waitForTimeout(500);

// Import asset
const [chooser] = await Promise.all([
  page.waitForEvent('filechooser', { timeout: 5000 }),
  (async () => {
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('menuitem', { name: /Import Asset/i }).click();
  })(),
]);
await chooser.setFiles([ASSET]);
await page.waitForTimeout(2000);

// Add bone2 + manually instrument the scene builder by wrapping it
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
console.log('Setup:', setup);

await page.waitForTimeout(2000);

// Probe state via the sceneBuilder
const probe = await page.evaluate(({ b2 }) => {
  const sb = window.__sb;
  const store = window.__store;
  const doc = store.getState();
  // Build the scene with a fake viewProj.
  const viewProj = new Float32Array(16);
  viewProj[0] = 1; viewProj[5] = 1; viewProj[10] = 1; viewProj[15] = 1;
  const scene = sb.buildSceneFromDocument(doc, { viewProj, viewportWidth: 800, viewportHeight: 600, time: 0 });
  return {
    commandCount: scene.commandCount,
    commands: (scene.commands ?? []).slice(0, scene.commandCount).map((c) => ({
      pipeline: c.pipeline, atlasId: c.atlasId,
      indexCount: c.indexCount, boneBase: c.boneBase, sortKey: c.sortKey,
      vertexOffset: c.vertexOffset, indexOffset: c.indexOffset,
    })),
  };
}, { b2: setup.b2 });
console.log('\n=== Scene BEFORE rotation ===');
console.log(JSON.stringify(probe, null, 2));

// Rotate bone2
await page.evaluate(async ({ b2 }) => {
  const store = window.__store;
  const m = await import('/@fs/Users/rajatbose/Desktop/spine2d/packages/document/src/index.ts');
  store.dispatch(m.setBoneTransform({ id: b2, bind: { rotation: 1.2 } }));
}, { b2: setup.b2 });

await page.waitForTimeout(800);

const probe2 = await page.evaluate(({ b2 }) => {
  const sb = window.__sb;
  const store = window.__store;
  const doc = store.getState();
  const viewProj = new Float32Array(16);
  viewProj[0] = 1; viewProj[5] = 1; viewProj[10] = 1; viewProj[15] = 1;
  const scene = sb.buildSceneFromDocument(doc, { viewProj, viewportWidth: 800, viewportHeight: 600, time: 0 });
  // Also check the bone's bind value post-dispatch
  const bone = doc.skeleton.bones[b2];
  return {
    commandCount: scene.commandCount,
    commands: (scene.commands ?? []).slice(0, scene.commandCount).map((c) => ({
      pipeline: c.pipeline, atlasId: c.atlasId, indexCount: c.indexCount,
      boneBase: c.boneBase, sortKey: c.sortKey,
    })),
    boneB2: bone ? { rotation: bone.bind.rotation, position: bone.bind.position } : null,
  };
}, { b2: setup.b2 });
console.log('\n=== Scene AFTER rotation ===');
console.log(JSON.stringify(probe2, null, 2));

console.log('\nLogs (last 15):');
for (const l of logs.slice(-15)) console.log(l);

await browser.close();
