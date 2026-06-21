/**
 * @s2d/viewport — public barrel.
 *
 * See CONTRACT.md for the full API surface.
 */

// Main component
export { Viewport, type ViewportProps, type BuildSceneArgs } from './Viewport.js';

// Tool framework
export {
  ToolManagerProvider,
  createDefaultRegistry,
  useActiveTool,
  useToolRegistry,
  type ToolManagerProviderProps,
  type ToolRegistry,
} from './ToolManager.js';

export {
  ToolBase,
  type Tool,
  type ToolId,
  type ToolContext,
  type ViewportPointerEvent,
  type ViewportWheelEvent,
  type ViewportKeyEvent,
  type ViewportSize,
  type ModifierKeys,
  SelectTool,
  BoneTool,
  MeshTool,
  WeightTool,
  PoseTool,
  IkTool,
  PanTool,
  KnifeTool,
} from './tools/index.js';

// Camera
export {
  CameraController,
  type CameraControllerOptions,
  type Bounds,
} from './camera-controller.js';

// Coordinate helpers
export {
  screenToWorld,
  worldToScreen,
  pixelDeltaToWorld,
  roundtripScreen,
  type CameraLike,
  type Point,
} from './coords.js';

// Snap
export {
  snapPoint,
  targetsFromVertices,
  type SnapTarget,
  type SnapTargetKind,
  type SnapResult,
  type SnapOptions,
} from './snap.js';

// Hit testing
export {
  hitTestBones,
  hitTestMeshVertex,
  hitTestTransformGizmo,
  computeBoneWorldFrames,
  distancePointToSegment,
  type BoneFrame,
  type BoneHit,
  type GizmoHandle,
  type HandleHit,
} from './hit-test.js';

// Onion skin
export {
  OnionSkinController,
  computeOnionSkinFrames,
  DEFAULT_ONION_SKIN,
  type OnionSkinConfig,
  type OnionSkinFrame,
} from './onion-skin.js';

// Gizmos
export { TransformGizmo, type TransformGizmoProps, type GizmoMode, type GizmoAxis } from './gizmos/TransformGizmo.js';
export { MarqueeBox, pointInMarquee, segmentInMarquee, type MarqueeBoxProps } from './gizmos/MarqueeBox.js';
export { BoneOverlay, type BoneOverlayProps } from './gizmos/BoneOverlay.js';
export { MeshOverlay, weightHeatColor, type MeshOverlayProps } from './gizmos/MeshOverlay.js';
