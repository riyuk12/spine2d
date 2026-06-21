/**
 * Scene export — convert a baked `Document` to a binary `.s2d`
 * `Uint8Array` via `@s2d/format`'s `serializeScene`, validating the
 * result before returning.
 *
 * The document → AuthoringScene mapping is intentionally lossy: the
 * binary format only stores the runtime-needed fields (no UUIDs, no
 * editor-only flags). We translate the doc into the format's
 * `AuthoringScene` shape, then delegate to `serializeScene`.
 */

import {
  serializeScene,
  validateScene,
  CURRENT_AUTHORING_VERSION,
  type AuthoringAnimation,
  type AuthoringBone,
  type AuthoringBoneTrack,
  type AuthoringDeformTrack,
  type AuthoringEventTrack,
  type AuthoringInput,
  type AuthoringKeyframe,
  type AuthoringMesh,
  type AuthoringScene,
  type AuthoringSlot,
  type AuthoringState,
  type AuthoringStateMachine,
  type AuthoringTransition,
  type BoneProperty,
  type ValidationIssue,
} from '@s2d/format';
import type { Document, KeyframeDoc, MeshDoc, TrackDoc } from '@s2d/document';
import type { ExportArtifact } from './types.js';

export class SceneExportError extends Error {
  constructor(
    message: string,
    public readonly issues: readonly ValidationIssue[],
  ) {
    super(message);
    this.name = 'SceneExportError';
  }
}

export interface SceneExportResult {
  artifact: ExportArtifact;
  warnings: ValidationIssue[];
}

/**
 * Serialize a (pre-baked) document to a `.s2d` binary artifact.
 *
 * Validation errors throw `SceneExportError`. Warnings are returned for
 * inclusion in the export report.
 */
export function exportScene(document: Document, filename = 'scene.s2d'): SceneExportResult {
  const scene = documentToAuthoringScene(document);
  const validation = validateScene(scene);
  const errors = validation.issues.filter((i) => i.severity === 'error');
  if (errors.length > 0) {
    throw new SceneExportError(
      `scene validation failed with ${errors.length} error(s)`,
      validation.issues,
    );
  }
  const bytes = serializeScene(scene);
  return {
    artifact: {
      name: filename,
      mimeType: 'application/octet-stream',
      data: bytes,
      sizeBytes: bytes.byteLength,
    },
    warnings: validation.issues.filter((i) => i.severity === 'warning'),
  };
}

// ---------------------------------------------------------------------------
// Document → AuthoringScene translation
// ---------------------------------------------------------------------------

export function documentToAuthoringScene(doc: Document): AuthoringScene {
  // Build deterministic id → string-id mapping (the authoring scene uses
  // string UUIDs already, so this is mostly a flatten).
  const bones: AuthoringBone[] = [];
  // Walk roots → topo order.
  const visited = new Set<string>();
  const visit = (id: string): void => {
    if (visited.has(id)) return;
    visited.add(id);
    const b = doc.skeleton.bones[id];
    if (!b) return;
    if (b.parentId) visit(b.parentId);
    bones.push({
      id: b.id,
      name: b.name,
      parentId: b.parentId,
      length: b.length,
      bindLocal: [1, 0, 0, 1, b.bind.position[0], b.bind.position[1]] as const,
    });
  };
  for (const rid of doc.skeleton.rootBoneIds) visit(rid);
  for (const id of Object.keys(doc.skeleton.bones)) visit(id);

  const meshes: AuthoringMesh[] = Object.values(doc.meshes).map((m) => meshDocToAuthoring(m));

  const slots: AuthoringSlot[] = doc.slotOrder
    .map((id) => doc.slots[id])
    .filter((x): x is NonNullable<typeof x> => !!x)
    .map((s) => ({
      id: s.id,
      name: s.name,
      defaultAttachmentId: s.attachmentId,
      blendMode: s.blendMode,
      color: { r: s.color[0], g: s.color[1], b: s.color[2], a: s.color[3] },
    }));

  const animations: AuthoringAnimation[] = Object.values(doc.animations).map((a) => {
    const boneTracks: AuthoringBoneTrack[] = [];
    const deformTracks: AuthoringDeformTrack[] = [];
    const eventTracks: AuthoringEventTrack[] = [];
    const eventByName = new Map<string, AuthoringEventTrack>();

    for (const t of Object.values(a.tracks)) {
      const kf = t.keyframeIds
        .map((id) => a.keyframes[id])
        .filter((k): k is KeyframeDoc => !!k)
        .sort((p, q) => p.time - q.time);
      if (t.target.kind === 'bone') {
        boneTracks.push({
          boneId: t.target.boneId,
          property: bonePropertyFor(t.target.property),
          keyframes: kf.map(toAuthoringKeyframe),
        });
      } else if (t.target.kind === 'deform') {
        deformTracks.push({
          meshId: t.target.meshId,
          vertexIndices: [t.target.vertexIndex],
          keyframes: kf.map(toAuthoringKeyframe),
        });
      } else if (t.target.kind === 'event') {
        const name = t.target.name;
        let track = eventByName.get(name);
        if (!track) {
          track = { name, frames: [] };
          eventByName.set(name, track);
          eventTracks.push(track);
        }
        for (const k of kf) track.frames.push(k.time);
      }
      // slot-color / slot-attachment / draw-order tracks are not yet
      // modelled in @s2d/format AuthoringAnimation; they round-trip via
      // the document but are dropped from the binary form. TODO.
    }
    return {
      id: a.id,
      name: a.name,
      duration: a.duration,
      boneTracks,
      deformTracks,
      eventTracks,
    };
  });

  const sm: AuthoringStateMachine = {
    states: Object.values(doc.stateMachine.states).map(
      (s): AuthoringState => ({
        id: s.id,
        name: s.name,
        animationId: s.animationId ?? '',
        loop: s.loop,
      }),
    ),
    transitions: Object.values(doc.stateMachine.transitions).map(
      (t): AuthoringTransition => ({
        id: t.id,
        fromStateId: t.fromStateId,
        toStateId: t.toStateId,
        duration: t.duration,
        condition: JSON.stringify(t.conditions),
        interruptible: t.interruptible,
      }),
    ),
    inputs: Object.values(doc.stateMachine.inputs).map(
      (i): AuthoringInput => ({
        id: i.id,
        name: i.name,
        type: i.kind,
        defaultValue:
          typeof i.defaultValue === 'boolean' ? (i.defaultValue ? 1 : 0) : (i.defaultValue ?? 0),
      }),
    ),
    defaultStateId: doc.stateMachine.initialStateId,
  };

  return {
    header: {
      version: CURRENT_AUTHORING_VERSION,
      flags: 0,
      savedAt: new Date().toISOString(),
    },
    atlas: {
      filename: 'scene.ktx2',
      width: 2048,
      height: 2048,
      format: 0,
    },
    bones,
    meshes,
    slots,
    animations,
    stateMachine: sm,
    canvas: { width: doc.meta.canvasWidth, height: doc.meta.canvasHeight },
  };
}

function meshDocToAuthoring(m: MeshDoc): AuthoringMesh {
  // Interleave x,y,u,v per vertex.
  const vertexCount = m.vertices.length / 2;
  const vertices = new Float32Array(vertexCount * 4);
  for (let i = 0; i < vertexCount; i++) {
    vertices[i * 4 + 0] = m.vertices[i * 2 + 0] ?? 0;
    vertices[i * 4 + 1] = m.vertices[i * 2 + 1] ?? 0;
    vertices[i * 4 + 2] = m.uvs[i * 2 + 0] ?? 0;
    vertices[i * 4 + 3] = m.uvs[i * 2 + 1] ?? 0;
  }
  const indices = new Uint16Array(m.indices);
  let boneBindings: string[] | undefined;
  let weights: Uint8Array | undefined;
  if (m.weights.length === vertexCount && vertexCount > 0) {
    boneBindings = [];
    weights = new Uint8Array(vertexCount * 4);
    for (let i = 0; i < vertexCount; i++) {
      const w = m.weights[i]!;
      for (let c = 0; c < 4; c++) {
        boneBindings.push(w.boneIds[c] ?? '');
        const wc = w.weights[c] ?? 0;
        weights[i * 4 + c] = Math.max(0, Math.min(255, Math.round(wc * 255)));
      }
    }
  }
  const out: AuthoringMesh = {
    id: m.id,
    vertices,
    indices,
  };
  if (m.name !== undefined) out.name = m.name;
  if (boneBindings !== undefined) out.boneBindings = boneBindings;
  if (weights !== undefined) out.weights = weights;
  if (m.assetId !== null) out.attachmentId = m.assetId;
  return out;
}

function bonePropertyFor(p: string): BoneProperty {
  if (p === 'rotate') return 'rotate';
  if (p === 'scaleX' || p === 'scaleY') return 'scale';
  return 'translate';
}

function toAuthoringKeyframe(k: KeyframeDoc): AuthoringKeyframe {
  const value = Array.isArray(k.value)
    ? k.value.map((x) => (typeof x === 'number' ? x : 0))
    : typeof k.value === 'number'
      ? [k.value]
      : [0];
  return {
    time: k.time,
    value,
    interp: k.interpolation === 'bezier' ? 'cubic' : k.interpolation,
  };
}

// Re-export for testing
export type { TrackDoc };
