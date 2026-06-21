/**
 * Asset import adapter — drives @s2d/assets's worker pipeline, registers
 * AssetRef in the document, and auto-creates a Collection (with its own
 * root bone, mesh, and slot) per imported image. Each image therefore
 * becomes its own self-contained data-block — the user sees a hierarchy
 * of independent collections in the outliner straight after import.
 *
 * Flow per imported image:
 *   1. Register the AssetRef.
 *   2. addCollection — fresh, named after the image.
 *   3. addBone — single root bone at the asset's pivot (length 100 so it's
 *      visible in the viewport).
 *   4. autoMeshAndWeight — alpha-trace the bitmap, simplify, Delaunay.
 *   5. addMesh — vertices/uvs/indices populated from step 4, weights all
 *      100% on the new root bone (the bind pose for a 1-bone rig).
 *   6. addSlot — bound to root bone, displaying the mesh.
 *
 * Re-meshing on subsequent bone-adds is handled by `autoRemeshHook.ts`.
 */

import {
  addBone,
  addCollection,
  addMesh,
  addSlot,
  defineCommand,
  newId,
  type AssetRef,
  type Id,
  type VertexWeights,
} from '@s2d/document';
import { AssetPipeline, type ImportedAsset } from '@s2d/assets';
import { getAdapterSingleton } from './singleton';
import { setAssetBitmap, getAssetBitmapURL as _url } from './assetBitmaps';
import { autoMeshAndWeight, type AutoMeshOptions } from '../render/autoMeshAndWeight';
import { setActiveCollectionId } from './activeCollection';
import { fitCameraToBounds } from '../render/cameraSingleton';
import { invalidateRestPose } from '../render/sceneBuilder';

// ---- Local commands (not in @s2d/document yet) -----------------------------

interface AddAssetPayload {
  ref: AssetRef;
}

export const addAssetCmd = defineCommand<AddAssetPayload>({
  type: 'asset/add',
  apply(draft, payload) {
    draft.assets[payload.ref.id] = payload.ref;
  },
});

interface RemoveAssetPayload {
  id: Id;
}

export const removeAssetCmd = defineCommand<RemoveAssetPayload>({
  type: 'asset/remove',
  apply(draft, payload) {
    delete draft.assets[payload.id];
  },
});

// ---- Pipeline singleton ----------------------------------------------------

let _pipeline: AssetPipeline | null = null;
function getPipeline(): AssetPipeline {
  if (!_pipeline) _pipeline = new AssetPipeline();
  return _pipeline;
}

// Re-export URL lookup for AssetBrowserHost.
export function getAssetBitmapURL(id: Id): string | undefined {
  return _url(id);
}

async function bitmapToBlobURL(bitmap: ImageBitmap): Promise<string> {
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(bitmap.width, bitmap.height)
      : (() => {
          const c = document.createElement('canvas');
          c.width = bitmap.width;
          c.height = bitmap.height;
          return c;
        })();
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to get 2d context');
  (ctx as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D).drawImage(
    bitmap,
    0,
    0,
  );
  const blob =
    'convertToBlob' in canvas
      ? await (canvas as OffscreenCanvas).convertToBlob({ type: 'image/png' })
      : await new Promise<Blob>((resolve, reject) => {
          (canvas as HTMLCanvasElement).toBlob((b) =>
            b ? resolve(b) : reject(new Error('toBlob failed')),
          );
        });
  return URL.createObjectURL(blob);
}

// ---- Public API -----------------------------------------------------------

export interface AssetImportResult {
  count: number;
  errors: string[];
  /** IDs of collections created by this import (one per asset). */
  collectionIds: Id[];
}

/**
 * Build the per-vertex weight list for a freshly-imported asset: every
 * vertex is 100% bound to the lone root bone (single-bone bind pose).
 */
function makeSingleBoneWeights(vertexCount: number, boneId: Id): VertexWeights[] {
  const out: VertexWeights[] = new Array(vertexCount);
  for (let i = 0; i < vertexCount; i++) {
    out[i] = { boneIds: [boneId], weights: [1] };
  }
  return out;
}

/**
 * "Next import" mesh options — set by the Image Deformer preset before it
 * opens the file picker, consumed (and cleared) by the next `importAssetFiles`
 * call. Module-level state because the file picker is an async DOM dialog and
 * we don't want to thread the option through the picker promise chain.
 */
let _nextImportMeshOpts: AutoMeshOptions | null = null;

export function setNextImportMeshOptions(opts: AutoMeshOptions | null): void {
  _nextImportMeshOpts = opts;
}

/**
 * Import a batch of files. Each imported asset gets its own collection,
 * root bone, mesh, and slot. See top-of-file comment for the step list.
 *
 * `meshOptions` overrides the auto-mesh strategy (e.g. force grid mode for
 * the Image Deformer preset). If unspecified, falls back to the value set by
 * `setNextImportMeshOptions` (then clears it), then to alpha-trace defaults.
 */
export async function importAssetFiles(
  files: FileList | File[],
  meshOptions?: AutoMeshOptions,
): Promise<AssetImportResult> {
  const list = Array.from(files);
  if (list.length === 0) return { count: 0, errors: [], collectionIds: [] };

  // Resolve mesh options: explicit arg > module-level stash > defaults.
  const effectiveMeshOpts: AutoMeshOptions = meshOptions ?? _nextImportMeshOpts ?? {};
  _nextImportMeshOpts = null;

  const { store, selection } = getAdapterSingleton();
  const pipeline = getPipeline();
  const errors: string[] = [];
  const collectionIds: Id[] = [];
  /** Root bone of the most recently created collection — used to auto-select
   *  after import so the BoneTool's parent resolver lands new strokes in the
   *  imported collection instead of falling back to `Default`. */
  let lastRootBoneId: Id | null = null;
  let count = 0;

  try {
    const imported: ImportedAsset[] = await pipeline.importFiles(list);

    for (const asset of imported) {
      try {
        const assetId = newId();
        const url = await bitmapToBlobURL(asset.bitmap);
        setAssetBitmap(assetId, asset.bitmap, url);

        const ref: AssetRef = {
          id: assetId,
          kind: 'image',
          name: asset.name,
          uri: `blob://${assetId}`,
          width: asset.originalSize.w,
          height: asset.originalSize.h,
        };
        store.dispatch(addAssetCmd({ ref }));

        // 1. New collection, named after the image, anchored at the origin.
        // Mesh vertices are centered around (0,0) by autoMeshAndWeight, so
        // the collection's origin is (0,0); user can re-position later.
        const collectionId = newId();
        store.dispatch(
          addCollection({
            id: collectionId,
            name: asset.name,
            origin: { x: 0, y: 0 },
          }),
        );
        collectionIds.push(collectionId);

        lastRootBoneId = null; // reset before each import iteration
        // 2. Root *anchor* — length 0 makes this an attach point, not a
        //    visible bone. Placed at the image CENTER in world Y-up
        //    (image renders at world `0..W, 0..-H`, so its centre is
        //    `(W/2, -H/2)`). Centring the bone matters once the user
        //    starts animating: rotating / scaling around the image
        //    centre is intuitive, around `(0, 0)` (the image's
        //    top-left corner) swings the whole rig wildly — a tiny
        //    angle change moves the mesh by a large pixel distance,
        //    which reads as "way too much deformation".
        const rootBoneId = newId();
        store.dispatch(
          addBone({
            id: rootBoneId,
            name: 'root',
            parentId: null,
            collectionId,
            length: 0,
            bind: {
              position: [asset.originalSize.w / 2, -asset.originalSize.h / 2],
            },
          }),
        );
        lastRootBoneId = rootBoneId;

        // 3. Auto-mesh from the bitmap. Default is alpha-trace + Delaunay;
        //    the Image Deformer preset passes `{ mode: 'grid' }`.
        const geometry = autoMeshAndWeight(asset.bitmap, effectiveMeshOpts);
        const vertexCount = geometry.vertices.length >>> 1;
        const weights = makeSingleBoneWeights(vertexCount, rootBoneId);

        const meshId = newId();
        store.dispatch(
          addMesh({
            id: meshId,
            name: asset.name,
            assetId,
            collectionId,
            vertices: geometry.vertices,
            uvs: geometry.uvs,
            indices: geometry.indices,
            weights,
          }),
        );

        // 4. Slot, bound to the root bone, displaying the mesh.
        store.dispatch(
          addSlot({
            name: asset.name,
            boneId: rootBoneId,
            collectionId,
            attachmentId: meshId,
            attachmentIds: [meshId],
          }),
        );

        count++;
      } catch (e) {
        errors.push(`${asset.name}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } catch (e) {
    errors.push(`Pipeline error: ${e instanceof Error ? e.message : String(e)}`);
  }

  // Make the most-recently-imported collection active so keyframe hotkeys
  // and the timeline immediately target what the user just brought in.
  // ALSO select the imported collection's root bone — the BoneTool's
  // parent / collection resolver consults the active selection, so this
  // ensures the user's first bone-stroke after import lands in the
  // imported collection rather than falling back to "Default" (the bug:
  // a freshly-imported character's bones would silently route to an
  // unrelated collection, decoupling the rig from the mesh and making
  // the user's drawn bones appear to do nothing to the image).
  if (collectionIds.length > 0) {
    const last = collectionIds[collectionIds.length - 1];
    if (last) setActiveCollectionId(last);
  }
  if (lastRootBoneId !== null) {
    selection.selectOne({ kind: 'bone', id: lastRootBoneId });
  }

  // Rest pose was captured before this import — drop it so the new
  // bone(s) get fresh rest matrices on next frame.
  invalidateRestPose();

  // Auto-fit the camera to fit all visible collections' assets.
  if (collectionIds.length > 0) {
    autoFitCameraToDocument();
  }

  return { count, errors, collectionIds };
}

/**
 * Compute the world-space bounding box of all visible collections' visible
 * slots and fit the camera so the whole thing's visible.
 *
 * Each slot's bone position + its mesh's asset size define a rectangle
 * (0..w, -h..0) in Y-up world space (after the document Y-down → world
 * Y-up flip).
 */
function autoFitCameraToDocument(): void {
  const { store } = getAdapterSingleton();
  const doc = store.getState();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const cid in doc.collections) {
    const c = doc.collections[cid];
    if (!c || !c.visible) continue;
    const ox = c.origin?.x ?? 0;
    const oy = c.origin?.y ?? 0;
    for (const slotId of c.slotIds) {
      const slot = doc.slots[slotId];
      if (!slot || slot.attachmentId === null) continue;
      const mesh = doc.meshes[slot.attachmentId];
      if (!mesh || mesh.assetId === null) continue;
      const asset = doc.assets[mesh.assetId];
      if (!asset) continue;
      const w = asset.width ?? 0;
      const h = asset.height ?? 0;
      if (w <= 0 || h <= 0) continue;
      // Atlas-space (0..w, 0..h) Y-down → world (0..w, -h..0) Y-up.
      const x0 = ox;
      const x1 = ox + w;
      const y0 = oy - h;
      const y1 = oy;
      if (x0 < minX) minX = x0;
      if (y0 < minY) minY = y0;
      if (x1 > maxX) maxX = x1;
      if (y1 > maxY) maxY = y1;
    }
  }
  if (!isFinite(minX)) return;
  // Use the actual viewport size if available, else a default.
  let vw = 800, vh = 600;
  if (typeof window !== 'undefined') {
    // Specifically the WebGPU viewport canvas — `querySelector('canvas')`
    // alone returns the FIRST canvas in DOM order, which is the asset
    // browser thumbnail (~80px square). Fitting against that collapsed
    // the zoom to the 0.05 lower clamp, rendering the freshly-imported
    // image as a near-invisible dot off-camera. The data-attribute is
    // set on the real viewport canvas in `@s2d/viewport/Viewport.tsx`.
    let canvas = document.querySelector<HTMLCanvasElement>(
      'canvas[data-s2d-viewport-canvas]',
    );
    if (!canvas) {
      // Fallback for older builds: pick the LARGEST canvas on the page.
      let best: HTMLCanvasElement | null = null;
      let bestArea = 0;
      for (const c of document.querySelectorAll('canvas')) {
        const r = c.getBoundingClientRect();
        const a = r.width * r.height;
        if (a > bestArea) {
          bestArea = a;
          best = c;
        }
      }
      canvas = best;
    }
    const r = canvas?.getBoundingClientRect();
    // Require a non-trivial canvas size — a freshly-mounted viewport
    // canvas can report tens of pixels before the React layout commits
    // its real dimensions. If we trust that value we end up zoomed-out
    // to 0.05 (the lower clamp in `fitCameraToBounds`) and the imported
    // image renders as an invisible speck. 200×150 is small enough to
    // accept narrow embedded viewports but large enough to reject the
    // pre-layout `36×22` we'd otherwise pick up.
    if (r && r.width >= 200 && r.height >= 150) {
      vw = r.width;
      vh = r.height;
    } else {
      vw = Math.max(1, window.innerWidth - 480); // rough: minus side panels
      vh = Math.max(1, window.innerHeight - 200);
    }
  }
  fitCameraToBounds({ minX, minY, maxX, maxY }, { width: vw, height: vh }, 64);
}

/** Programmatically open a file picker for asset import. */
export function openAssetPicker(meshOptions?: AutoMeshOptions): Promise<AssetImportResult> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,image/svg+xml,.psd';
    input.multiple = true;
    input.onchange = async () => {
      const result = input.files
        ? await importAssetFiles(input.files, meshOptions)
        : { count: 0, errors: [], collectionIds: [] };
      resolve(result);
    };
    input.click();
  });
}

/** Drop-target hook. */
export function makeDropHandlers(
  onResult?: (r: AssetImportResult) => void,
  meshOptions?: AutoMeshOptions,
) {
  return {
    onDragOver: (e: React.DragEvent) => {
      if (Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    },
    onDrop: async (e: React.DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer.files.length > 0) {
        const result = await importAssetFiles(e.dataTransfer.files, meshOptions);
        onResult?.(result);
      }
    },
  };
}
