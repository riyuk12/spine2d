/**
 * Commit a knife-tool polygon into a new collection.
 *
 * Called by the editor when `KnifeTool` fires its `onClose(outline)` callback
 * while cutout mode is active. The outline is a flat `[x0,y0,x1,y1,...]`
 * array in image-pixel/world coordinates (cutout mode renders the source
 * asset at world origin, so the two coordinate systems coincide).
 *
 * For each polygon we create:
 *   • **A new collection** — each cutout is its own data-block, matching the
 *     user's Spine-style organization.
 *   • **A root bone** at the polygon's centroid (no parent — every cutout
 *     is its own rig until the user reparents).
 *   • **A triangulated mesh**: the outline plus interior Delaunay-style
 *     vertices via `autoMesh`, vertices stored in bone-local space, UVs
 *     sub-regioning the source asset.
 *   • **A slot** bound to the bone, attachment = the mesh.
 *
 * Every mesh vertex is weighted 1.0 to the new bone. Moving the bone moves
 * the cutout rigidly. Future weight-paint passes can spread to multiple
 * bones once the user adds them.
 */

import {
  addBone,
  addCollection,
  addMesh,
  addSlot,
  newId,
  type Document,
  type DocumentStore,
  type Id,
  type VertexWeights,
} from '@s2d/document';
import { autoMesh } from '@s2d/mesh';

export interface CommitPolygonOptions {
  store: DocumentStore;
  doc: Document;
  assetId: Id;
  assetW: number;
  assetH: number;
  /** Flat outline `[x0,y0,x1,y1,...]` in image-pixel/world coords. */
  outline: readonly number[];
  /** Display name for the new collection (and its bone/slot). */
  name?: string;
  /**
   * Interior mesh density: target spacing between interior verts in image
   * units. Defaults to `min(W, H) / 12` — about a dozen verts across the
   * shorter side, which gives reasonable deformation without exploding the
   * vert count for small cutouts.
   */
  density?: number;
}

export interface CommitPolygonResult {
  collectionId: Id;
  boneId: Id;
  meshId: Id;
  slotId: Id;
  vertexCount: number;
  triangleCount: number;
}

export function commitPolygon(opts: CommitPolygonOptions): CommitPolygonResult | null {
  const { store, assetId, assetW, assetH, outline } = opts;
  if (assetW <= 0 || assetH <= 0) return null;
  if (outline.length < 6) return null; // need ≥3 points

  // Convert flat outline → Point2[] for autoMesh.
  const outlinePts: { x: number; y: number }[] = [];
  for (let i = 0; i + 1 < outline.length; i += 2) {
    outlinePts.push({ x: outline[i]!, y: outline[i + 1]! });
  }
  if (outlinePts.length < 3) return null;

  // Centroid for the bone position. Use the outline only (not interior verts)
  // so the bone sits at the user's visual center of the cut.
  let cx = 0;
  let cy = 0;
  for (const p of outlinePts) {
    cx += p.x;
    cy += p.y;
  }
  cx /= outlinePts.length;
  cy /= outlinePts.length;

  // Density: derive from outline bbox so small cuts get proportionally
  // smaller interior spacing.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of outlinePts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const bboxW = Math.max(1, maxX - minX);
  const bboxH = Math.max(1, maxY - minY);
  const density = opts.density ?? Math.max(8, Math.min(bboxW, bboxH) / 12);

  const mesh = autoMesh(outlinePts, density);
  if (mesh.indices.length === 0) return null;

  // `autoMesh` returns interleaved [x, y, u_bbox, v_bbox] — we want bone-local
  // verts + asset-sub-region UVs, so extract just the positions and recompute
  // UVs against the asset's full extent.
  const vertCount = mesh.vertices.length / 4;
  const vertices: number[] = new Array(vertCount * 2);
  const uvs: number[] = new Array(vertCount * 2);
  const weights: VertexWeights[] = new Array(vertCount);

  const boneId = newId();
  // Vertex space conventions:
  //   • outline arrives in WORLD coords (Y-up); the asset in cutout mode
  //     renders at world (0..W, 0..-H), so a click on image-pixel (X,Y)
  //     gives world (X, -Y).
  //   • `mesh.vertices` is stored in the document's Y-DOWN image-pixel
  //     convention; sceneBuilder negates Y at pack time to get world Y-up
  //     (see sceneBuilder.ts:641 "Pack-time Y negation"). So we negate Y
  //     here to undo the world→doc convention shift.
  //   • `bone.bind.position` stays in WORLD coords (Y-up) because that's
  //     where FK lives; the inverseRest captured from the bone's world
  //     bind matrix cancels the +(cx,cy) translation, then world_now
  //     reapplies it, putting the cutout at its drawn position at rest.
  //   • UVs use the doc-Y-down coords directly — atlas UV (0,0) is the
  //     top-left of the source image.
  for (let i = 0; i < vertCount; i++) {
    const xw = mesh.vertices[i * 4]!;
    const yw = mesh.vertices[i * 4 + 1]!;
    const docX = xw;
    const docY = -yw;
    vertices[i * 2] = docX;
    vertices[i * 2 + 1] = docY;
    uvs[i * 2] = docX / assetW;
    uvs[i * 2 + 1] = docY / assetH;
    weights[i] = { boneIds: [boneId], weights: [1] };
  }

  const indices: number[] = Array.from(mesh.indices);

  // Name fallback: "Cut N" where N is one past the current cutout-shaped
  // collections (collections whose name starts with "Cut "). Avoids
  // colliding with the default collection.
  const baseName = opts.name?.trim() || nextCutoutName(opts.doc);

  // 1) Collection.
  const collectionId = newId();
  store.dispatch(addCollection({ id: collectionId, name: baseName }));

  // 2) Bone — root of the new collection at the polygon centroid.
  const boneLength = Math.max(8, Math.min(bboxW, bboxH) / 3);
  store.dispatch(
    addBone({
      id: boneId,
      name: baseName,
      parentId: null,
      collectionId,
      bind: { position: [cx, cy] },
      length: boneLength,
    }),
  );

  // 3) Mesh.
  const meshId = newId();
  store.dispatch(
    addMesh({
      id: meshId,
      name: `${baseName} mesh`,
      assetId,
      collectionId,
      vertices,
      uvs,
      indices,
      weights,
    }),
  );

  // 4) Slot bound to the bone, with the mesh as its attachment.
  const slotId = newId();
  store.dispatch(
    addSlot({
      id: slotId,
      name: baseName,
      boneId,
      collectionId,
      attachmentId: meshId,
      attachmentIds: [meshId],
    }),
  );

  return {
    collectionId,
    boneId,
    meshId,
    slotId,
    vertexCount: vertCount,
    triangleCount: indices.length / 3,
  };
}

function nextCutoutName(doc: Document): string {
  let n = 1;
  const taken = new Set(
    Object.values(doc.collections).map((c) => c.name),
  );
  while (taken.has(`Cut ${n}`)) n++;
  return `Cut ${n}`;
}
