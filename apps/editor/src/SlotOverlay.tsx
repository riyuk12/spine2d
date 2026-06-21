/**
 * DOM-overlay rendering of slot attachments. Each slot with an active mesh
 * attachment and a known asset bitmap is rendered as a positioned <img>
 * sized to the asset's intrinsic dimensions and centered on the slot's
 * bone position (FK-resolved).
 *
 * This is a stopgap until the WebGPU sprite pipeline in @s2d/renderer is
 * fully wired. It demonstrates the import → display loop visually.
 *
 * The overlay is `pointer-events: none` so the underlying Viewport tools
 * still receive pointer input.
 */

import { useMemo } from 'react';
import { useDocument } from './adapters/DocumentContext';
import { getAssetBitmapURL } from './adapters/assetBitmaps';

interface SlotRender {
  slotId: string;
  url: string;
  x: number;
  y: number;
  width: number;
  height: number;
  drawOrder: number;
}

/**
 * Walk the document and produce the list of slots that have everything
 * needed to render: an active attachment mesh, the mesh's asset, and the
 * bitmap is loaded in the cache.
 */
function collectRenderableSlots(doc: ReturnType<typeof useDocument>): SlotRender[] {
  const out: SlotRender[] = [];
  for (const slotId of doc.slotOrder) {
    const slot = doc.slots[slotId];
    if (!slot || slot.attachmentId === null) continue;
    const mesh = doc.meshes[slot.attachmentId];
    if (!mesh || mesh.assetId === null) continue;
    const asset = doc.assets[mesh.assetId];
    if (!asset) continue;
    const url = getAssetBitmapURL(mesh.assetId);
    if (!url) continue;
    const bone = doc.skeleton.bones[slot.boneId];
    const bx = bone?.bind?.position?.[0] ?? 0;
    const by = bone?.bind?.position?.[1] ?? 0;
    out.push({
      slotId,
      url,
      x: bx,
      y: by,
      width: asset.width ?? 100,
      height: asset.height ?? 100,
      drawOrder: slot.drawOrder ?? 0,
    });
  }
  out.sort((a, b) => a.drawOrder - b.drawOrder);
  return out;
}

interface SlotOverlayProps {
  /** Viewport scroll/pan transform in world units. */
  cameraX?: number;
  cameraY?: number;
  cameraZoom?: number;
  /** Viewport size in CSS pixels. */
  viewportWidth?: number;
  viewportHeight?: number;
}

export function SlotOverlay({
  cameraX = 0,
  cameraY = 0,
  cameraZoom = 1,
  viewportWidth = 800,
  viewportHeight = 600,
}: SlotOverlayProps): JSX.Element {
  const doc = useDocument();
  const slots = useMemo(() => collectRenderableSlots(doc), [doc]);

  // Center origin is viewport midpoint; world units → CSS pixels via zoom.
  const cx = viewportWidth / 2;
  const cy = viewportHeight / 2;

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        overflow: 'hidden',
      }}
      data-slot-overlay
    >
      {slots.map((s) => {
        const screenX = cx + (s.x - cameraX) * cameraZoom - (s.width * cameraZoom) / 2;
        const screenY = cy + (s.y - cameraY) * cameraZoom - (s.height * cameraZoom) / 2;
        return (
          <img
            key={s.slotId}
            src={s.url}
            alt=""
            style={{
              position: 'absolute',
              left: screenX,
              top: screenY,
              width: s.width * cameraZoom,
              height: s.height * cameraZoom,
              imageRendering: 'auto',
              userSelect: 'none',
            }}
            draggable={false}
          />
        );
      })}
    </div>
  );
}
