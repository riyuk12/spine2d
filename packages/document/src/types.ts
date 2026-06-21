/**
 * @s2d/document — Type definitions for the editor's source-of-truth document.
 *
 * All authoring entities have stable string IDs (UUID-like via nanoid).
 * References between entities are ALWAYS by ID, never by index — indices
 * are computed at export time when baking the binary `.s2d` format.
 */

// ---------------------------------------------------------------------------
// Core scalar types
// ---------------------------------------------------------------------------

export type Id = string;

/** [x, y] */
export type Vec2 = readonly [number, number];

/** [r, g, b, a] each 0..1 */
export type RGBA = readonly [number, number, number, number];

/** Local-space TRS transform of a bone. */
export interface Transform {
  position: Vec2;
  rotation: number; // radians
  scale: Vec2;
  shear: Vec2;
}

// ---------------------------------------------------------------------------
// Project meta
// ---------------------------------------------------------------------------

export interface ProjectMeta {
  /** Project ID — useful for IndexedDB keying. */
  id?: Id;
  name: string;
  canvasWidth: number;
  canvasHeight: number;
  fps: number;
  createdAt: number;
  updatedAt: number;
  /** Optional thumbnail (data URL) used by the project browser. */
  thumbnail?: string;
}

// ---------------------------------------------------------------------------
// Assets
// ---------------------------------------------------------------------------

export type AssetKind = 'image' | 'atlas' | 'audio' | 'font';

export interface AssetRef {
  id: Id;
  kind: AssetKind;
  name: string;
  /** Logical URI — may be `idb://...`, `blob://...`, `file://...`, or relative. */
  uri: string;
  width?: number;
  height?: number;
  /** SHA-256 hex digest of the bytes; lets us dedupe assets. */
  hash?: string;
  /** Original file size in bytes. */
  byteLength?: number;
  /** MIME type if known. */
  mimeType?: string;
  /** Free-form metadata bag for asset-pipeline output. */
  metadata?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Skeleton
// ---------------------------------------------------------------------------

export interface BoneDoc {
  id: Id;
  name: string;
  /** Parent bone ID; null for root bones. */
  parentId: Id | null;
  /** Collection this bone belongs to. */
  collectionId: Id;
  /** Bind-pose (setup) local transform. */
  bind: Transform;
  /** Visual length, used for editor handles and IK chain segments. */
  length: number;
  /** Inherit rotation/scale from parent? */
  inheritRotation: boolean;
  inheritScale: boolean;
  /** Editor-only color hint. */
  color?: RGBA;
}

export interface SkeletonDoc {
  /** Ordered list of root bone IDs (the editor preserves explicit root order). */
  rootBoneIds: Id[];
  bones: Record<Id, BoneDoc>;
  /**
   * Editor-preview IK constraints. Applied AFTER FK during sceneBuilder's
   * pose evaluation in `ikConstraintOrder`. At export time `bakeIkToFk`
   * flattens them into baked FK keyframes (PLAN §0 "No runtime IK").
   * Optional for backward-compat with pre-Phase-3 documents.
   */
  ikConstraints?: Record<Id, IkConstraintDoc>;
  ikConstraintOrder?: Id[];
}

/**
 * Inverse-kinematics constraint authored against the document model.
 *
 * `chain` is the bone IDs root-of-chain first, end-effector last. The 2-bone
 * analytic solver runs when `chain.length === 2`; longer chains will be
 * routed through FABRIK in a follow-up phase (currently a no-op so old
 * scenes don't break).
 *
 * `targetBoneId` names the bone whose world translation drives the IK — its
 * own animation tracks remain in effect, so the typical setup is a tip-bone
 * whose translateX/Y are keyframed by the animator.
 *
 * `mix` blends between full FK (0) and full IK (1). Per-keyframe mix
 * animation will be added when an `ik-mix` track type lands.
 */
export interface IkConstraintDoc {
  id: Id;
  name: string;
  /** Bone IDs in chain order, root-first, end-effector last. */
  chain: Id[];
  /** Bone whose world position the chain reaches toward. */
  targetBoneId: Id;
  /** Optional pole-hint bone (2-bone solve only — biases the bend direction). */
  poleBoneId?: Id;
  /** Blend factor between FK (0) and IK (1). Defaults to 1 when omitted. */
  mix: number;
  /** FABRIK iteration cap (ignored for the 2-bone analytic case). */
  iterations: number;
  /** Convergence tolerance in world units for FABRIK. */
  tolerance?: number;
}

// ---------------------------------------------------------------------------
// Meshes
// ---------------------------------------------------------------------------

/** A single vertex's bone weights. References bones by ID. */
export interface VertexWeights {
  boneIds: Id[]; // up to 4
  weights: number[]; // sum to 1.0
}

export interface MeshDoc {
  id: Id;
  name: string;
  /** Collection this mesh belongs to. */
  collectionId: Id;
  /** Source asset (image attachment) this mesh deforms. */
  assetId: Id | null;
  /** Vertex positions in local mesh space, length = numVertices*2. */
  vertices: number[];
  /** UVs, length = numVertices*2, range 0..1. */
  uvs: number[];
  /** Triangle indices into the vertex list. */
  indices: number[];
  /** Per-vertex bone bindings; length = numVertices. */
  weights: VertexWeights[];
  /** Optional ordered outline edge vertex indices (closed loop). */
  edges?: number[];
  /** Free-form deform vertex order remap used by mesh tools. */
  hull?: number;
}

// ---------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------

export type BlendMode = 'normal' | 'additive' | 'multiply' | 'screen';

export interface SlotDoc {
  id: Id;
  name: string;
  /** Collection this slot belongs to. */
  collectionId: Id;
  /** Bone this slot is attached to. */
  boneId: Id;
  /** Currently active attachment (mesh) ID — may be null (hidden). */
  attachmentId: Id | null;
  /** Available attachment options (mesh IDs) the slot can swap between. */
  attachmentIds: Id[];
  color: RGBA;
  blendMode: BlendMode;
  /** Default draw order; the slots map's overall order applies via array. */
  drawOrder: number;
}

// ---------------------------------------------------------------------------
// Collections (Blender-style data-block grouping a mesh + skeleton + Action)
// ---------------------------------------------------------------------------

export interface CollectionDoc {
  id: Id;
  name: string;
  /** World-space origin of the collection. All children render relative to this. */
  origin: { x: number; y: number };
  /** Root bones of the collection's skeleton (parent === null in collection-local space). */
  rootBoneIds: Id[];
  /** Slots belonging to this collection (ordered for draw). */
  slotIds: Id[];
  /** The Action that receives this collection's keyframes (Blender model). */
  activeAnimationId: Id | null;
  visible: boolean;
  locked: boolean;
}

// ---------------------------------------------------------------------------
// Animation
// ---------------------------------------------------------------------------

export type InterpolationType = 'stepped' | 'linear' | 'bezier';

/**
 * Bezier tangent control. For a track between keyframes (t0,v0) -> (t1,v1),
 * the out-tangent of k0 and in-tangent of k1 define the curve.
 * Components are stored normalized 0..1 in time and any range in value.
 */
export interface BezierTangent {
  /** Time delta to the control point as a fraction (0..1) of the segment. */
  dt: number;
  /** Value delta from the keyframe's value. */
  dv: number;
}

export interface KeyframeDoc {
  id: Id;
  /** Time in seconds. */
  time: number;
  /** Property value at this keyframe. Shape depends on track property. */
  value: number | number[] | string | boolean;
  interpolation: InterpolationType;
  /** Only used when interpolation === 'bezier'. */
  inTangent?: BezierTangent;
  outTangent?: BezierTangent;
}

export type TrackTarget =
  | { kind: 'bone'; boneId: Id; property: 'translateX' | 'translateY' | 'rotate' | 'scaleX' | 'scaleY' | 'shearX' | 'shearY' }
  | { kind: 'slot-color'; slotId: Id }
  | { kind: 'slot-attachment'; slotId: Id }
  | { kind: 'draw-order' }
  | { kind: 'deform'; meshId: Id; vertexIndex: number; axis: 'x' | 'y' }
  | { kind: 'event'; name: string };

export interface TrackDoc {
  id: Id;
  target: TrackTarget;
  /** Keyframe IDs in time-sorted order. */
  keyframeIds: Id[];
  /** Whether this track participates in additive mixing. */
  additive?: boolean;
}

export interface AnimationDoc {
  id: Id;
  name: string;
  /**
   * Collection this animation is scoped to. `null` is allowed for the
   * legacy/default global animation used before collections existed.
   */
  collectionId: Id | null;
  /** Duration in seconds. */
  duration: number;
  /** Loop region for editor preview only. */
  loopStart?: number;
  loopEnd?: number;
  tracks: Record<Id, TrackDoc>;
  keyframes: Record<Id, KeyframeDoc>;
}

// ---------------------------------------------------------------------------
// State machine
// ---------------------------------------------------------------------------

export type InputKind = 'bool' | 'number' | 'trigger';

export interface InputDoc {
  id: Id;
  name: string;
  kind: InputKind;
  defaultValue: number | boolean;
  /** Inclusive range for number inputs (editor UI hint). */
  min?: number;
  max?: number;
}

export type ConditionOp =
  | 'eq'
  | 'neq'
  | 'lt'
  | 'lte'
  | 'gt'
  | 'gte'
  | 'true'
  | 'false'
  | 'fired';

export interface ConditionDoc {
  inputId: Id;
  op: ConditionOp;
  value?: number | boolean;
}

export type ConditionGroup = {
  /** AND-all / OR-any across child clauses. */
  combinator: 'all' | 'any';
  conditions: ConditionDoc[];
  groups?: ConditionGroup[];
};

export interface StateDoc {
  id: Id;
  name: string;
  /** Animation that plays in this state, or null for an empty state. */
  animationId: Id | null;
  /** Playback speed multiplier. */
  speed: number;
  loop: boolean;
  /** Editor-only position of the node in the graph. */
  position?: Vec2;
}

export interface TransitionDoc {
  id: Id;
  fromStateId: Id;
  toStateId: Id;
  /** Crossfade duration in seconds. */
  duration: number;
  /** Whether running transitions can be interrupted. */
  interruptible: boolean;
  conditions: ConditionGroup;
  /** Optional minimum exit time before transition is allowed (0..1 of source duration). */
  exitTime?: number;
  priority?: number;
}

export interface StateMachineDoc {
  states: Record<Id, StateDoc>;
  transitions: Record<Id, TransitionDoc>;
  inputs: Record<Id, InputDoc>;
  /** Entry state. */
  initialStateId: Id | null;
}

// ---------------------------------------------------------------------------
// Top-level document
// ---------------------------------------------------------------------------

/** Current document schema version. Bump when migrations are introduced. */
export const DOCUMENT_SCHEMA_VERSION = 2;

export interface Document {
  /** Stable document ID — survives renames. */
  id: Id;
  /** Schema version for migration framework. */
  version: number;
  meta: ProjectMeta;
  assets: Record<Id, AssetRef>;
  skeleton: SkeletonDoc;
  meshes: Record<Id, MeshDoc>;
  slots: Record<Id, SlotDoc>;
  /** Slot draw order (top-down); IDs into `slots`. */
  slotOrder: Id[];
  animations: Record<Id, AnimationDoc>;
  /** Blender-style data-blocks. Every bone/slot/mesh/animation lives in one. */
  collections: Record<Id, CollectionDoc>;
  /** Display order for collections in the outliner. */
  collectionOrder: Id[];
  stateMachine: StateMachineDoc;
}
