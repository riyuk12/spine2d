import { getGL } from './context.js';
import { DEBUG } from '../utils/debug.js';

let atlasTexture = null;

export function uploadAtlas(imageBitmap) {
  const gl = getGL();
  if (atlasTexture) gl.deleteTexture(atlasTexture);
  atlasTexture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, imageBitmap);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);

  if (DEBUG.enabled) {
    let firstPixel = 'unknown';
    try {
      // Read first pixel via OffscreenCanvas
      const oc = new OffscreenCanvas(imageBitmap.width, imageBitmap.height);
      const ctx = oc.getContext('2d');
      ctx.drawImage(imageBitmap, 0, 0);
      const px = ctx.getImageData(0, 0, 1, 1).data;
      firstPixel = `rgba(${px[0]},${px[1]},${px[2]},${px[3]})`;
    } catch (_) { /* swallow */ }
    console.log(`[mmp:atlas] uploaded w=${imageBitmap.width} h=${imageBitmap.height} firstPixel=${firstPixel}`);
  }

  return atlasTexture;
}

export function bindAtlas(unit = 0) {
  const gl = getGL();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, atlasTexture);
}

export function hasAtlas() { return atlasTexture !== null; }
