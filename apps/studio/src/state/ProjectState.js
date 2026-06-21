import { EventBus } from '../utils/EventBus.js';
import { createProject } from '../data/schema.js';
import { BoneHierarchy } from '../core/BoneHierarchy.js';
import { MeshBuffer } from '../gl/MeshBuffer.js';
import { Undo } from '../utils/Undo.js';

/**
 * Central project state + runtime GPU buffer management.
 */
class _ProjectState {
  constructor() {
    this.project = createProject();
    this.atlasBitmap = null;   // ImageBitmap
    this.hierarchy = new BoneHierarchy();
    /** @type {Map<string, MeshBuffer>} regionId → MeshBuffer */
    this.meshBuffers = new Map();
  }

  // ── Atlas ──────────────────────────────────────────────────────────────────

  setAtlas(bitmap, filename) {
    this.atlasBitmap = bitmap;
    this.project.atlas = { filename, width: bitmap.width, height: bitmap.height };
    EventBus.emit('atlas:changed');
  }

  // ── Regions ────────────────────────────────────────────────────────────────

  addRegion(region) {
    Undo.push('add region');
    region.drawOrder = this.project.regions.length;
    this.project.regions.push(region);
    this._syncMeshBuffer(region);
    EventBus.emit('regions:changed');
    return region;
  }

  updateRegionMesh(region) {
    Undo.push('update region mesh');
    this._syncMeshBuffer(region);
    EventBus.emit('regions:changed');
  }

  deleteRegion(regionId) {
    const idx = this.project.regions.findIndex(r => r.id === regionId);
    if (idx < 0) return;
    Undo.push('delete region');
    this.project.regions.splice(idx, 1);
    this.meshBuffers.get(regionId)?.destroy();
    this.meshBuffers.delete(regionId);
    delete this.project.skin.regionBindings[regionId];
    EventBus.emit('regions:changed');
  }

  _syncMeshBuffer(region) {
    if (!this.meshBuffers.has(region.id)) {
      this.meshBuffers.set(region.id, new MeshBuffer());
    }
    const skinBindings = this.project.skin.regionBindings[region.id] ?? {};
    this.meshBuffers.get(region.id).upload(region, skinBindings, this.hierarchy.indexMap);
  }

  rebuildAllBuffers() {
    for (const region of this.project.regions) {
      this._syncMeshBuffer(region);
    }
  }

  // ── Bones ──────────────────────────────────────────────────────────────────

  addBone(bone) {
    Undo.push('add bone');
    this.project.bones.push(bone);
    this.hierarchy.rebuild(this.project.bones);
    this.hierarchy.updateAll();
    EventBus.emit('bones:changed');
    return bone;
  }

  deleteBone(boneId) {
    Undo.push('delete bone');
    this.project.bones = this.project.bones.filter(b => b.id !== boneId);
    for (const b of this.project.bones) {
      if (b.parentId === boneId) b.parentId = null;
    }
    this.hierarchy.rebuild(this.project.bones);
    this.hierarchy.updateAll();
    EventBus.emit('bones:changed');
  }

  /**
   * Update a bone's local transform.
   *
   * NOTE: this is called continuously during pose drags. We do NOT push an
   * undo snapshot per drag-move — pose tools push once at gesture start
   * (via `beginPoseDrag()`) and once at gesture end (via `endPoseDrag()`),
   * coalescing the drag into a single undo entry.
   */
  updateBoneTransform(boneId, props) {
    const boneData = this.project.bones.find(b => b.id === boneId);
    if (boneData) Object.assign(boneData.localTransform, props);
    this.hierarchy.setBoneTransform(boneId, props);
  }

  beginPoseDrag(label = 'pose drag') {
    Undo.push(label);
  }

  // ── Skin ───────────────────────────────────────────────────────────────────

  updateSkin() {
    Undo.push('update skin');
    this.rebuildAllBuffers();
    EventBus.emit('skin:changed');
  }

  // ── Animations ────────────────────────────────────────────────────────────

  addAnimation(anim) {
    Undo.push('add animation');
    this.project.animations.push(anim);
    EventBus.emit('animations:changed');
    return anim;
  }

  // ── Compose ───────────────────────────────────────────────────────────────

  /** Lazy-initialize compositeTransform and compositeVertexPositions for a region. */
  initCompositeData(region) {
    if (!region.mesh.vertices.length) return;
    // Reset if stale (vertex count changed since last layout activation)
    if (region.compositeVertexPositions !== null &&
        region.compositeVertexPositions.length !== region.mesh.vertices.length) {
      region.compositeVertexPositions = null;
    }
    // Compute centroid of mesh vertices in atlas px space
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const v of region.mesh.vertices) {
      if (v.pos.x < minX) minX = v.pos.x; if (v.pos.x > maxX) maxX = v.pos.x;
      if (v.pos.y < minY) minY = v.pos.y; if (v.pos.y > maxY) maxY = v.pos.y;
    }
    if (region.compositeTransform === null) {
      region.compositeTransform = {
        x: (minX + maxX) / 2, y: (minY + maxY) / 2,
        dx: 0, dy: 0, rotation: 0, scaleX: 1, scaleY: 1,
        anchorOffsetX: 0, anchorOffsetY: 0,
      };
    } else if (region.compositeTransform.dx === undefined) {
      // Migrate from old format
      region.compositeTransform.dx = 0;
      region.compositeTransform.dy = 0;
      region.compositeTransform.anchorOffsetX = 0;
      region.compositeTransform.anchorOffsetY = 0;
    }
    if (region.compositeVertexPositions === null) {
      region.compositeVertexPositions = region.mesh.vertices.map(v => ({ x: v.pos.x, y: v.pos.y }));
    }
  }

  // ── Serialization ─────────────────────────────────────────────────────────

  loadProject(projectData, atlasBitmap) {
    this.project = projectData;
    this.atlasBitmap = atlasBitmap;
    this.hierarchy.rebuild(this.project.bones);
    this.hierarchy.updateAll();
    this.rebuildAllBuffers();
    Undo.clear();
    EventBus.emit('project:loaded');
    EventBus.emit('atlas:changed');
    EventBus.emit('regions:changed');
    EventBus.emit('bones:changed');
    EventBus.emit('animations:changed');
  }

  // ── Undo snapshot / restore ────────────────────────────────────────────────

  /**
   * Capture a serialisable snapshot of the project. Used by Undo.
   * GPU resources (atlas bitmap, mesh buffers) are intentionally excluded —
   * they're either immutable (atlas) or fully derived (mesh buffers).
   */
  _snapshot() {
    return JSON.parse(JSON.stringify(this.project));
  }

  /**
   * Restore a snapshot produced by `_snapshot()`. Rebuilds the hierarchy
   * and re-uploads every mesh buffer.
   *
   * Does NOT touch the atlas bitmap (assumed unchanged across undo) and
   * does NOT call Undo.push (Undo flips `silent` for the duration).
   */
  _restore(snap) {
    this.project = JSON.parse(JSON.stringify(snap));
    this.hierarchy.rebuild(this.project.bones);
    this.hierarchy.updateAll();
    this.rebuildAllBuffers();
    EventBus.emit('project:loaded');
    EventBus.emit('atlas:changed');
    EventBus.emit('regions:changed');
    EventBus.emit('bones:changed');
    EventBus.emit('skin:changed');
    EventBus.emit('animations:changed');
  }
}

export const ProjectState = new _ProjectState();

// Wire Undo to the project state singleton.
Undo.setup(
  () => ProjectState._snapshot(),
  (snap) => ProjectState._restore(snap),
);
