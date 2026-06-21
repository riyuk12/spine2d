import earcut from 'earcut';
import { createVertex } from '../data/schema.js';

/**
 * Helpers for mesh triangulation and UV computation.
 */
export class MeshHelper {
  /**
   * Build mesh vertices + indices from a polygon defined in atlas pixel space.
   * UVs are computed from atlas dimensions.
   */
  static fromPolygon(polygon, atlasW, atlasH) {
    const vertices = polygon.map(p =>
      createVertex(p.x, p.y, p.x / atlasW, p.y / atlasH)
    );
    const flat = polygon.flatMap(p => [p.x, p.y]);
    const indices = earcut(flat);
    return { vertices, indices };
  }

  /**
   * Add an interior point to a mesh and re-triangulate.
   * polygon: [{x,y},...] — boundary ring (atlas pixel)
   * interior: [{x,y},...] — interior points
   */
  static triangulateWithInterior(polygon, interior, atlasW, atlasH) {
    const allPts = [...polygon, ...interior];
    const vertices = allPts.map(p =>
      createVertex(p.x, p.y, p.x / atlasW, p.y / atlasH)
    );
    const flat = allPts.flatMap(p => [p.x, p.y]);
    // earcut: first polygon.length vertices are the outer ring
    const holeIndices = polygon.length > 0 ? [] : [];
    const indices = earcut(flat, holeIndices.length ? holeIndices : undefined);
    return { vertices, indices };
  }
}
