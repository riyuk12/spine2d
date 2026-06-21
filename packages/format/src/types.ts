/**
 * Editor-side ("authoring") document types for a Spine2D scene.
 *
 * These are *richer* than the binary (.s2d) form:
 *   - References use stable string UUIDs instead of numeric indices.
 *   - Many fields are optional and may be partial during editing.
 *   - Float ranges are kept un-quantized so the curve editor has full
 *     precision; the export pipeline quantizes per `quantize.ts`.
 *
 * The runtime never sees these types — only the binary `Scene` view does.
 *
 * Mirrors §3 and §11 of PLAN.md.
 */

export type UUID = string;

/** Schema version — bumped whenever the editor representation changes. */
export const CURRENT_AUTHORING_VERSION = 2 as const;

/** 2x3 affine matrix [m00, m01, m02, m10, m11, m12] (row-major). */
export type AffineMat = readonly [number, number, number, number, number, number];

export interface AuthoringHeader {
  version: number;
  /** Bitflags. bit0 = atlas embedded. */
  flags: number;
  /** Editor schema timestamp for sanity. */
  savedAt?: string;
}

export interface AuthoringAtlasRef {
  /** Relative path to sibling atlas file. */
  filename: string;
  width: number;
  height: number;
  /** GPU texture format enum — see schema/scene.fbs AtlasRef.format. */
  format: number;
}

export interface AuthoringBone {
  id: UUID;
  name: string;
  /** Parent bone id; null for root. */
  parentId: UUID | null;
  length: number;
  bindLocal: AffineMat;
}

export interface AuthoringMesh {
  id: UUID;
  name?: string;
  /** Interleaved [x, y, u, v] per vertex. */
  vertices: Float32Array;
  /** Triangle list. */
  indices: Uint16Array;
  /** Optional skinning data: 4 bone refs per vertex (by UUID). */
  boneBindings?: UUID[];
  /** 4 weights per vertex, normalized to sum 255 at export. */
  weights?: Uint8Array;
  /** Attachment ID this mesh represents (asset pipeline). */
  attachmentId?: UUID;
}

export interface AuthoringSlot {
  id: UUID;
  name: string;
  /** Default mesh attachment by id; null for "empty" slot. */
  defaultAttachmentId: UUID | null;
  /** "normal" | "additive" | "multiply" | "screen". */
  blendMode: 'normal' | 'additive' | 'multiply' | 'screen';
  /** RGBA 0..1. */
  color: { r: number; g: number; b: number; a: number };
}

export type KeyframeInterp = 'stepped' | 'linear' | 'cubic' | 'ease';

/** Unquantized keyframe authored in the editor. */
export interface AuthoringKeyframe {
  /** Time in seconds (float). */
  time: number;
  /** Up to 4 channels, depending on the track property. */
  value: readonly number[];
  /** Bezier handles in user space, x ∈ [0..1]. */
  tangentIn?: readonly [number, number];
  tangentOut?: readonly [number, number];
  interp: KeyframeInterp;
}

export type BoneProperty = 'translate' | 'rotate' | 'scale';

export interface AuthoringBoneTrack {
  boneId: UUID;
  property: BoneProperty;
  keyframes: AuthoringKeyframe[];
}

export interface AuthoringDeformTrack {
  meshId: UUID;
  vertexIndices: number[];
  keyframes: AuthoringKeyframe[];
}

export interface AuthoringEventTrack {
  name: string;
  /** Trigger times in seconds. */
  frames: number[];
}

export interface AuthoringAnimation {
  id: UUID;
  name: string;
  /** Duration in seconds. */
  duration: number;
  boneTracks: AuthoringBoneTrack[];
  deformTracks: AuthoringDeformTrack[];
  eventTracks: AuthoringEventTrack[];
}

export type InputType = 'bool' | 'number' | 'trigger';

export interface AuthoringInput {
  id: UUID;
  name: string;
  type: InputType;
  defaultValue: number;
}

export interface AuthoringTransition {
  id: UUID;
  fromStateId: UUID;
  toStateId: UUID;
  /** Crossfade duration in seconds. */
  duration: number;
  /** Free-form expression evaluated against inputs. */
  condition: string;
  interruptible: boolean;
}

export interface AuthoringState {
  id: UUID;
  name: string;
  animationId: UUID;
  loop: boolean;
}

export interface AuthoringStateMachine {
  states: AuthoringState[];
  transitions: AuthoringTransition[];
  inputs: AuthoringInput[];
  defaultStateId: UUID | null;
}

export interface AuthoringScene {
  header: AuthoringHeader;
  atlas: AuthoringAtlasRef;
  bones: AuthoringBone[];
  meshes: AuthoringMesh[];
  slots: AuthoringSlot[];
  animations: AuthoringAnimation[];
  stateMachine: AuthoringStateMachine;
  /** Canvas size (for position quantization range). */
  canvas: { width: number; height: number };
}

// ─── Validation result ────────────────────────────────────────────────────

export type ValidationSeverity = 'error' | 'warning';

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: string;
  message: string;
  /** Optional path into the scene, e.g. "bones[3].parent". */
  path?: string;
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
}
