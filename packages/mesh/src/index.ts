/**
 * @s2d/mesh — public barrel.
 *
 * Mesh authoring (editor) and runtime data structures for the spine2d
 * motion-graphics editor. See CONTRACT.md for the API surface and PLAN.md §6
 * for the design rationale.
 */

export type {
  AlphaImage,
  Edge,
  Mesh,
  MeshEditState,
  Point2,
  PolygonWithHoles,
  UVRect,
  Vertex,
} from './types.js';

export {
  autoMesh,
  buildGridMesh,
  pointInPolygon,
  poissonDiskSample,
  simplifyPolygon,
  traceAlphaOutline,
} from './auto-mesh.js';

export {
  constrainedDelaunay,
  delaunayTriangulate,
  earcutTriangulate,
} from './triangulate.js';

export {
  addVertex,
  emptyState,
  insertEdge,
  moveVertex,
  removeVertex,
  splitEdge,
} from './edit.js';

export {
  checkWindingOrder,
  findDegenerateTriangles,
  findSelfIntersections,
  fixWindingOrder,
} from './validate.js';

export {
  applyDeform,
  applyDeformToMesh,
  buildDeformTrack,
  type DeformTrack,
} from './deform.js';

export {
  computeOffsetBounds,
  dequantizeOffsets,
  dequantizePair,
  offsetScale,
  quantizeOffsets,
  type OffsetBounds,
  type QuantizedOffsets,
} from './quantize.js';

export { packAtlas, packMesh, unpackMesh } from './serialize.js';
