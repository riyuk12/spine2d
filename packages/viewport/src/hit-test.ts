/**
 * Pointer hit-testing utilities.
 *
 * Bone picking goes through `@s2d/skeleton`'s `hitTest` when a runtime
 * skeleton is available; for editor-time document-only picking (no
 * runtime skeleton has been built yet) we ship a smaller equivalent that
 * works against the `Document.skeleton.bones` map.
 */

import type { Document, Id } from '@s2d/document';

export interface PointLike {
  x: number;
  y: number;
}

export interface BoneHit {
  boneId: Id;
  distance: number;
  /** Parametric position along the segment, 0=head, 1=tip, clamped. */
  t: number;
}

/**
 * Distance from `p` to segment `ab`. Returns both the distance and the
 * parametric `t` (clamped 0..1).
 */
export function distancePointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { distance: number; t: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) {
    return { distance: Math.hypot(px - ax, py - ay), t: 0 };
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return { distance: Math.hypot(px - cx, py - cy), t };
}

/**
 * Pick the nearest bone in document-space to the world point `(px, py)`.
 *
 * Uses the bind-pose transform — sufficient for the Bone / Select tools
 * where bones haven't been animated yet. The Pose tool should use the
 * runtime skeleton's `hitTest` instead for sub-frame-accurate picking.
 */
export function hitTestBones(
  doc: Document,
  px: number,
  py: number,
  threshold: number,
): BoneHit | null {
  // Build world-space transforms by walking parents. This is O(bones) and
  // allocates one small map per call; tools call this on pointer events,
  // not per frame, so it's fine.
  const bones = doc.skeleton.bones;
  const worldMap = computeBoneWorldFrames(doc);

  let best: BoneHit | null = null;
  let bestDist = threshold;

  for (const id of Object.keys(bones)) {
    const b = bones[id]!;
    const frame = worldMap.get(id);
    if (!frame) continue;
    const { ox, oy, tx, ty } = frame;
    if (b.length <= 0) {
      const d = Math.hypot(px - ox, py - oy);
      if (d <= bestDist) {
        bestDist = d;
        best = { boneId: id, distance: d, t: 0 };
      }
      continue;
    }
    const { distance, t } = distancePointToSegment(px, py, ox, oy, tx, ty);
    if (distance <= bestDist) {
      bestDist = distance;
      best = { boneId: id, distance, t };
    }
  }

  return best;
}

export interface BoneFrame {
  ox: number; // head world position
  oy: number;
  tx: number; // tip world position
  ty: number;
  rotation: number; // accumulated world rotation in radians
  scaleX: number;
  scaleY: number;
}

/**
 * Compute world frames for every bone in the document's bind pose.
 * Exported so overlay renderers can reuse the result.
 */
export function computeBoneWorldFrames(doc: Document): Map<Id, BoneFrame> {
  const bones = doc.skeleton.bones;
  const out = new Map<Id, BoneFrame>();

  const visit = (id: Id): BoneFrame | null => {
    const cached = out.get(id);
    if (cached) return cached;
    const b = bones[id];
    if (!b) return null;
    let parentFrame: BoneFrame | null = null;
    if (b.parentId !== null) {
      parentFrame = visit(b.parentId);
    }
    const bind = b.bind;
    const lx = bind.position[0];
    const ly = bind.position[1];
    const rot = bind.rotation;
    const sx = bind.scale[0];
    const sy = bind.scale[1];

    let ox: number;
    let oy: number;
    let worldRot: number;
    let worldSx: number;
    let worldSy: number;
    if (parentFrame) {
      const c = Math.cos(parentFrame.rotation);
      const s = Math.sin(parentFrame.rotation);
      const px = lx * parentFrame.scaleX;
      const py = ly * parentFrame.scaleY;
      ox = parentFrame.ox + c * px - s * py;
      oy = parentFrame.oy + s * px + c * py;
      worldRot = parentFrame.rotation + (b.inheritRotation ? rot : rot);
      worldSx = parentFrame.scaleX * sx;
      worldSy = parentFrame.scaleY * sy;
    } else {
      ox = lx;
      oy = ly;
      worldRot = rot;
      worldSx = sx;
      worldSy = sy;
    }

    const c = Math.cos(worldRot);
    const s = Math.sin(worldRot);
    const len = b.length * worldSx;
    const tx = ox + c * len;
    const ty = oy + s * len;
    const frame: BoneFrame = {
      ox,
      oy,
      tx,
      ty,
      rotation: worldRot,
      scaleX: worldSx,
      scaleY: worldSy,
    };
    out.set(id, frame);
    return frame;
  };

  for (const id of Object.keys(bones)) visit(id);
  return out;
}

/**
 * Pick the nearest mesh vertex within `threshold` (world units). The mesh
 * is identified by id; its vertices are stored interleaved as `[x,y,...]`.
 */
export function hitTestMeshVertex(
  doc: Document,
  meshId: Id,
  px: number,
  py: number,
  threshold: number,
): { index: number; distance: number } | null {
  const mesh = doc.meshes[meshId];
  if (!mesh) return null;
  const v = mesh.vertices;
  let bestIdx = -1;
  let bestDist = threshold;
  for (let i = 0, j = 0; i + 1 < v.length; i += 2, j++) {
    const d = Math.hypot(v[i]! - px, v[i + 1]! - py);
    if (d <= bestDist) {
      bestDist = d;
      bestIdx = j;
    }
  }
  if (bestIdx < 0) return null;
  return { index: bestIdx, distance: bestDist };
}

export type GizmoHandle =
  | 'translate'
  | 'translate-x'
  | 'translate-y'
  | 'rotate'
  | 'scale-x'
  | 'scale-y'
  | 'scale-uniform';

export interface HandleHit {
  handle: GizmoHandle;
  distance: number;
}

/**
 * Hit-test gizmo handles. `centerScreen` is the gizmo origin in CSS pixels;
 * `pxThreshold` is the pick radius in CSS pixels.
 */
export function hitTestTransformGizmo(
  cursorScreen: PointLike,
  centerScreen: PointLike,
  size: number,
  pxThreshold: number,
): HandleHit | null {
  const dx = cursorScreen.x - centerScreen.x;
  const dy = cursorScreen.y - centerScreen.y;
  const r = Math.hypot(dx, dy);

  // Inner square = uniform translate
  if (Math.abs(dx) <= pxThreshold && Math.abs(dy) <= pxThreshold) {
    return { handle: 'translate', distance: r };
  }
  // Rotate ring takes precedence over axis ends so that clicking exactly at
  // the tip of an axis (which is also on the ring) selects the ring.
  if (Math.abs(r - size) <= pxThreshold) {
    return { handle: 'rotate', distance: Math.abs(r - size) };
  }
  // X axis handle — exclude the ring-edge band so it doesn't shadow rotate.
  if (Math.abs(dy) <= pxThreshold && dx > 0 && dx < size - pxThreshold) {
    return { handle: 'translate-x', distance: Math.abs(dy) };
  }
  // Y axis handle (screen y-up means dy negative)
  if (Math.abs(dx) <= pxThreshold && -dy > 0 && -dy < size - pxThreshold) {
    return { handle: 'translate-y', distance: Math.abs(dx) };
  }
  return null;
}
