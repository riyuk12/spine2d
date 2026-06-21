/**
 * HTML export — wrap the serialized `.s2d` bytes and a reference to
 * `@s2d/runtime` in a single self-contained HTML page suitable for
 * `file://` preview or quick "share a link" workflows.
 *
 * The scene bytes are embedded as a base64 data URL inside a `<script>`
 * tag; the runtime is loaded from a configurable CDN URL (default:
 * the unpkg latest pin). This keeps the HTML artifact small.
 *
 * For a fully offline build, the caller can substitute
 * `options.runtimeScriptInline` with the actual runtime source.
 */

import type { ExportArtifact } from './types.js';

export interface HtmlExportOptions {
  /** Page title. */
  title?: string;
  /** URL of the runtime script. Default: unpkg `@s2d/runtime` latest. */
  runtimeScriptUrl?: string;
  /** Optional inline runtime source — used in place of the CDN URL. */
  runtimeScriptInline?: string;
  /** Atlas bytes — embedded alongside the scene if provided. */
  atlasBytes?: Uint8Array;
  /** Page width/height. Default 800x600. */
  width?: number;
  height?: number;
}

export interface HtmlExportResult {
  artifact: ExportArtifact;
}

/**
 * Build a single-file HTML preview embedding the scene as a base64 data
 * URL plus a reference to the runtime loader.
 */
export function exportHtml(sceneBytes: Uint8Array, options: HtmlExportOptions = {}): HtmlExportResult {
  const title = options.title ?? 'spine2d preview';
  const runtimeUrl = options.runtimeScriptUrl ?? 'https://unpkg.com/@s2d/runtime@latest/dist/index.js';
  const w = options.width ?? 800;
  const h = options.height ?? 600;

  const sceneB64 = bytesToBase64(sceneBytes);
  const atlasB64 = options.atlasBytes ? bytesToBase64(options.atlasBytes) : null;

  const runtimeImport = options.runtimeScriptInline
    ? `<script type="module">\n${options.runtimeScriptInline}\n</script>`
    : `<script type="module" src="${escapeAttr(runtimeUrl)}"></script>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  html, body { margin: 0; padding: 0; background: #111; color: #eee;
    font: 14px system-ui, -apple-system, sans-serif; }
  #stage { display: flex; align-items: center; justify-content: center;
    width: 100vw; height: 100vh; }
  canvas { background: #222; box-shadow: 0 4px 24px rgba(0,0,0,.4); }
</style>
${runtimeImport}
</head>
<body>
<div id="stage"><canvas id="c" width="${w}" height="${h}"></canvas></div>
<script type="module">
  const SCENE_B64 = "${sceneB64}";
  const ATLAS_B64 = ${atlasB64 ? `"${atlasB64}"` : 'null'};
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  const sceneBytes = b64ToBytes(SCENE_B64);
  const atlasBytes = ATLAS_B64 ? b64ToBytes(ATLAS_B64) : null;
  // Defer until the runtime ES module finishes loading.
  window.addEventListener('load', async () => {
    try {
      const mod = await import("${escapeAttr(runtimeUrl)}");
      if (!mod?.Player) {
        console.warn('spine2d runtime exposed no Player export — preview disabled');
        return;
      }
      const player = await mod.Player.create({
        canvas: document.getElementById('c'),
        sceneBytes,
        atlasBytes,
      });
      player.play(player.defaultAnimation ?? 'idle');
    } catch (e) {
      console.error('failed to bootstrap preview', e);
    }
  });
</script>
</body>
</html>
`;

  const data = new TextEncoder().encode(html);
  return {
    artifact: {
      name: 'scene.html',
      mimeType: 'text/html',
      data,
      sizeBytes: data.byteLength,
    },
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function bytesToBase64(bytes: Uint8Array): string {
  // Cross-runtime base64. Browsers have `btoa`, Node has `Buffer`.
  // We avoid relying on either to keep the package isomorphic.
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i++) bin += String.fromCharCode(bytes[i]!);
  const g = globalThis as { btoa?: (s: string) => string; Buffer?: { from: (b: Uint8Array) => { toString: (e: string) => string } } };
  if (typeof g.btoa === 'function') return g.btoa(bin);
  if (g.Buffer) return g.Buffer.from(bytes).toString('base64');
  // Last-ditch fallback (slow but correct).
  return manualBase64(bytes);
}

function manualBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    out += chars[a >> 2];
    out += chars[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < bytes.length ? chars[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < bytes.length ? chars[c & 63] : '=';
  }
  return out;
}

function escapeAttr(s: string): string {
  return s.replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
