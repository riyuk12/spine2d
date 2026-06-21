import { EventBus } from '../utils/EventBus.js';

class _SelectionState {
  constructor() {
    this.regionId = null;
    this.boneId = null;
    this.vertexIds = new Set();
    this.animationId = null;
  }

  selectRegion(id) {
    this.regionId = id;
    this.vertexIds.clear();
    EventBus.emit('selection:changed');
  }

  selectBone(id) {
    this.boneId = id;
    EventBus.emit('selection:changed');
  }

  selectAnimation(id) {
    this.animationId = id;
    EventBus.emit('selection:changed');
    EventBus.emit('animation:selected', id);
  }

  toggleVertex(id) {
    if (this.vertexIds.has(id)) this.vertexIds.delete(id);
    else this.vertexIds.add(id);
    EventBus.emit('selection:changed');
  }

  clearVertices() {
    this.vertexIds.clear();
    EventBus.emit('selection:changed');
  }

  clear() {
    this.regionId = null;
    this.boneId = null;
    this.vertexIds.clear();
    EventBus.emit('selection:changed');
  }
}

export const SelectionState = new _SelectionState();
