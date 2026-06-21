import { installLogCapture, dumpLogsToClipboard } from './utils/debug.js';
installLogCapture();
import { initGL } from './gl/context.js';
import { Renderer } from './gl/Renderer.js';
import { MouseHandler } from './input/MouseHandler.js';
import { EditMode } from './modes/EditMode.js';
import { RigMode } from './modes/RigMode.js';
import { AnimateMode } from './modes/AnimateMode.js';
import { LayoutMode } from './modes/LayoutMode.js';
import { Toolbar } from './ui/Toolbar.js';
import { RegionList } from './ui/RegionList.js';
import { RegionPreview } from './ui/RegionPreview.js';
import { BoneTree } from './ui/BoneTree.js';
import { Inspector } from './ui/Inspector.js';
import { AnimList } from './ui/AnimList.js';
import { Timeline } from './ui/Timeline.js';
import { ComposeViewport } from './ui/ComposeViewport.js';
import { ProjectState } from './state/ProjectState.js';
import { AnimationState } from './state/AnimationState.js';
import { SelectionState } from './state/SelectionState.js';
import { EventBus } from './utils/EventBus.js';
import { Undo } from './utils/Undo.js';
import { uploadAtlas } from './gl/TextureManager.js';
import { exportProject } from './data/serializer.js';

// ── Init WebGL ──────────────────────────────────────────────────────────────
initGL();

const glCanvas      = document.getElementById('gl-canvas');
const overlayCanvas = document.getElementById('overlay-canvas');
const overlayCtx    = overlayCanvas.getContext('2d');

const composeCanvas  = document.getElementById('compose-canvas');
const composeOverlay = document.getElementById('compose-overlay');
const composeCtx     = composeCanvas.getContext('2d');
const composeOvCtx   = composeOverlay.getContext('2d');

const mouse           = new MouseHandler();
const renderer        = new Renderer(mouse);
const composeViewport = new ComposeViewport(composeCanvas);

// ── Modes ───────────────────────────────────────────────────────────────────
const editMode    = new EditMode(mouse, overlayCtx);
const layoutMode  = new LayoutMode(composeViewport, composeOvCtx);
const rigMode     = new RigMode(composeViewport, composeOvCtx);
const animateMode = new AnimateMode(composeViewport, composeOvCtx);

let currentMode     = editMode;
let currentModeName = 'edit';

// ── UI ───────────────────────────────────────────────────────────────────────
const toolbar        = new Toolbar();
const regionList     = new RegionList();
const regionPreview  = new RegionPreview(document.getElementById('region-previews'));
const boneTree       = new BoneTree();
const inspector      = new Inspector();
const animList       = new AnimList();
const timeline       = new Timeline();

// ── Mode switching ───────────────────────────────────────────────────────────
function switchMode(name) {
  currentMode.deactivate();
  currentModeName = name;

  // Atlas mode uses WebGL canvases; Layout/Rig/Animate use the 2D compose canvas
  const inAtlas = name === 'edit';
  glCanvas.style.display       = inAtlas ? 'block' : 'none';
  overlayCanvas.style.display  = inAtlas ? 'block' : 'none';
  composeCanvas.style.display  = inAtlas ? 'none'  : 'block';
  composeOverlay.style.display = inAtlas ? 'none'  : 'block';

  if (name === 'edit')         currentMode = editMode;
  else if (name === 'layout')  currentMode = layoutMode;
  else if (name === 'rig')     currentMode = rigMode;
  else if (name === 'animate') currentMode = animateMode;

  currentMode.activate();
  toolbar.setActiveMode(name);
  toolbar.setTools(currentMode.toolButtons ?? []);
}

EventBus.on('mode:switch', switchMode);
EventBus.on('tool:select', (tool) => currentMode.setTool?.(tool));
EventBus.on('animate:addKeyframe', () => animateMode.recordKeyframe());

// ── Atlas import ─────────────────────────────────────────────────────────────
document.getElementById('import-btn').addEventListener('click', () => {
  document.getElementById('file-atlas').click();
});

document.getElementById('file-atlas').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  const bitmap = await createImageBitmap(file);
  uploadAtlas(bitmap);
  ProjectState.setAtlas(bitmap, file.name);
  mouse.fitRect(0, 0, bitmap.width, bitmap.height);
  composeViewport.fitRect(0, 0, bitmap.width, bitmap.height);
  document.getElementById('hint-text').textContent =
    `Atlas: ${file.name} (${bitmap.width}×${bitmap.height}). Use Draw Poly to cut regions.`;
  e.target.value = '';
});

// ── Project export ────────────────────────────────────────────────────────────
document.getElementById('export-btn').addEventListener('click', exportProject);

// ── Debug: Dump Logs button ──────────────────────────────────────────────────
const dumpBtn = document.getElementById('dump-logs-btn');
if (dumpBtn) dumpBtn.addEventListener('click', () => dumpLogsToClipboard(200));

// ── Undo / Redo hotkeys ──────────────────────────────────────────────────────
// Cmd/Ctrl + Z = undo. Cmd/Ctrl + Shift + Z (or + Y) = redo.
// Skipped when focus is in a text input so the browser's native input undo
// still works inside name fields, number boxes, etc.
window.addEventListener('keydown', (e) => {
  const target = e.target;
  const tag = (target && target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || (target && target.isContentEditable)) return;
  const mod = e.metaKey || e.ctrlKey;
  if (!mod) return;
  if (e.key === 'z' || e.key === 'Z') {
    e.preventDefault();
    if (e.shiftKey) Undo.redo();
    else Undo.undo();
  } else if (e.key === 'y' || e.key === 'Y') {
    e.preventDefault();
    Undo.redo();
  }
});

// ── Hint updates ─────────────────────────────────────────────────────────────
EventBus.on('hint', msg => {
  document.getElementById('hint-text').textContent = msg;
});

// ── Panel resizer drag ────────────────────────────────────────────────────────
const resizer        = document.getElementById('panel-resizer');
const previewSection = document.getElementById('region-preview-section');
if (resizer && previewSection) {
  let _resizing = false, _startY = 0, _startH = 0;
  resizer.addEventListener('mousedown', e => {
    _resizing = true;
    _startY = e.clientY;
    _startH = previewSection.offsetHeight;
    e.preventDefault();
  });
  window.addEventListener('mousemove', e => {
    if (!_resizing) return;
    const dy = e.clientY - _startY;
    const newH = Math.max(80, Math.min(previewSection.parentElement.offsetHeight - 80, _startH + dy));
    previewSection.style.flex = `0 0 ${newH}px`;
  });
  window.addEventListener('mouseup', () => { _resizing = false; });
}

// ── RAF loop ──────────────────────────────────────────────────────────────────
let lastTime = 0;
function frame(ts) {
  const dt = Math.min((ts - lastTime) / 1000, 0.05);
  lastTime = ts;

  AnimationState.tick(dt);

  if (currentModeName === 'edit') {
    renderer.render(false);
    currentMode.drawOverlay(overlayCtx);
  } else {
    currentMode.drawFrame(composeCtx);
    currentMode.drawOverlay(composeOvCtx);
  }

  requestAnimationFrame(frame);
}

// ── Start ─────────────────────────────────────────────────────────────────────
editMode.activate();
toolbar.setActiveMode('edit');
toolbar.setTools(editMode.toolButtons);
requestAnimationFrame(ts => { lastTime = ts; requestAnimationFrame(frame); });
