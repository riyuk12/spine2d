let gl = null;
let canvas = null;

export function initGL() {
  canvas = document.getElementById('gl-canvas');
  gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: false });
  if (!gl) throw new Error('WebGL2 not supported');

  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  fitToContainer();

  const ro = new ResizeObserver(fitToContainer);
  ro.observe(canvas.parentElement);

  return gl;
}

export function getGL() { return gl; }
export function getCanvas() { return canvas; }

function fitToContainer() {
  const wrap = canvas.parentElement;
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;
  canvas.width = w;
  canvas.height = h;
  // Also size the overlay canvas
  const ov = document.getElementById('overlay-canvas');
  if (ov) { ov.width = w; ov.height = h; }
  // Size compose canvases
  const cc = document.getElementById('compose-canvas');
  const co = document.getElementById('compose-overlay');
  if (cc) { cc.width = w; cc.height = h; }
  if (co) { co.width = w; co.height = h; }
  if (gl) gl.viewport(0, 0, w, h);
}
