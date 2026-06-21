// Asset loader. Two responsibilities:
//   1. Resolve a `PlayerOptions.src` into an ArrayBuffer + a parsed SceneView.
//   2. Resolve a `PlayerOptions.atlas` into an upload-ready ImageBitmap or
//      KTX2 buffer.
//
// Loader is intentionally framework-free — it uses fetch + the WHATWG
// ImageBitmap path so it works in workers, in Node 18+ (with a fetch poly),
// and in service-worker contexts.

import { loadScene, type SceneView } from '@s2d/format';

export type AtlasInput = string | ArrayBuffer | ImageBitmap;
export type SrcInput = string | ArrayBuffer;

export interface LoadedAssets {
  scene: SceneView;
  /** Raw scene buffer kept alive so zero-copy SceneView remains valid. */
  sceneBuffer: ArrayBuffer;
  /**
   * Atlas resource. `ImageBitmap` for PNG / decoded paths; `ArrayBuffer`
   * for KTX2 payloads which the renderer decodes itself.
   */
  atlas: ImageBitmap | ArrayBuffer;
}

const KTX2_RE = /\.ktx2(\?|#|$)/i;

/** Fetch any URL into an ArrayBuffer. Honours range requests if the server allows. */
async function fetchBuffer(url: string): Promise<ArrayBuffer> {
  // Range-request streaming: if the server advertises Accept-Ranges we could
  // fan out chunked reads. For now we issue a single request — most .s2d
  // files are <1MB and HTTP/2 already pipelines well. This is the documented
  // stub described in the contract.
  const res = await fetch(url);
  if (!res.ok) throw new Error(`s2d: fetch ${url} → ${res.status}`);
  return res.arrayBuffer();
}

async function decodePng(buf: ArrayBuffer): Promise<ImageBitmap> {
  const blob = new Blob([buf], { type: 'image/png' });
  return createImageBitmap(blob);
}

export async function loadSceneAndAtlas(
  src: SrcInput,
  atlas: AtlasInput,
): Promise<LoadedAssets> {
  const sceneBuffer =
    typeof src === 'string' ? await fetchBuffer(src) : src;
  const scene = loadScene(sceneBuffer);

  let atlasResource: ImageBitmap | ArrayBuffer;
  if (typeof atlas === 'string') {
    const buf = await fetchBuffer(atlas);
    atlasResource = KTX2_RE.test(atlas) ? buf : await decodePng(buf);
  } else if (atlas instanceof ArrayBuffer) {
    // We can't sniff KTX2 vs PNG without reading bytes — caller's choice.
    atlasResource = atlas;
  } else {
    atlasResource = atlas;
  }

  return { scene, sceneBuffer, atlas: atlasResource };
}

/**
 * Convenience: load both an `.s2d` and its sibling atlas (`.ktx2` first,
 * then `.png`). Resolves with a unified result.
 */
export async function loadSceneFromUrl(url: string): Promise<LoadedAssets> {
  const sceneBuffer = await fetchBuffer(url);
  const scene = loadScene(sceneBuffer);
  // Try sibling .ktx2; fall back to .png.
  const base = url.replace(/\.s2d(\?.*)?$/i, '');
  let atlas: ImageBitmap | ArrayBuffer;
  try {
    atlas = await fetchBuffer(base + '.ktx2');
  } catch {
    const pngBuf = await fetchBuffer(base + '.png');
    atlas = await decodePng(pngBuf);
  }
  return { scene, sceneBuffer, atlas };
}
