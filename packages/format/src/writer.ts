/**
 * Authoring → binary serializer.
 *
 * Accepts an `AuthoringScene` (UUID-referenced, float values) and emits a
 * compact, FlatBuffers-encoded Uint8Array suitable for direct runtime load.
 */

import * as flatbuffers from 'flatbuffers';
import * as fb from './generated/scene_generated.js';
import {
  packColorRGBA,
  quantizeChannels,
  quantizeI8Tangent,
  quantizeTime,
  rangeForBoneProperty,
  deformRange,
} from './quantize.js';
import type {
  AuthoringAnimation,
  AuthoringBoneTrack,
  AuthoringDeformTrack,
  AuthoringEventTrack,
  AuthoringKeyframe,
  AuthoringScene,
  AuthoringSlot,
  AuthoringStateMachine,
  BoneProperty,
} from './types.js';

const BLEND_MODE_MAP: Record<AuthoringSlot['blendMode'], number> = {
  normal: 0,
  additive: 1,
  multiply: 2,
  screen: 3,
};

const PROPERTY_MAP: Record<BoneProperty, number> = {
  translate: 0,
  rotate: 1,
  scale: 2,
};

const INTERP_MAP = { stepped: 0, linear: 1, cubic: 2, ease: 3 } as const;

const INPUT_TYPE_MAP = { bool: 0, number: 1, trigger: 2 } as const;

export interface SerializeOptions {
  /** Override the schema version embedded in the Header. */
  version?: number;
  /** Override flags bitfield. */
  flags?: number;
}

/**
 * Serialize a scene to a Uint8Array (the underlying buffer is the FlatBuffers
 * payload, including the file_identifier). The result can be persisted as-is.
 */
export function serializeScene(
  scene: AuthoringScene,
  options: SerializeOptions = {},
): Uint8Array {
  const builder = new flatbuffers.Builder(1024);

  // Build id → index lookups so internal references collapse to indices.
  const boneIndex = indexById(scene.bones);
  const meshIndex = indexById(scene.meshes);
  const animationIndex = indexById(scene.animations);
  const stateIndex = indexById(scene.stateMachine.states);

  // ── Bones ──────────────────────────────────────────────────────────────
  const boneOffsets = scene.bones.map((bone) => {
    const nameOff = builder.createString(bone.name);
    // Generated overload is `number[] | Float32Array`; widen the readonly tuple.
    const bindOff = fb.Bone.createBindLocalVector(builder, [...bone.bindLocal]);
    fb.Bone.startBone(builder);
    fb.Bone.addParent(
      builder,
      bone.parentId == null ? -1 : (boneIndex.get(bone.parentId) ?? -1),
    );
    fb.Bone.addName(builder, nameOff);
    fb.Bone.addLength(builder, bone.length);
    fb.Bone.addBindLocal(builder, bindOff);
    return fb.Bone.endBone(builder);
  });
  const bonesVec = fb.Scene.createBonesVector(builder, boneOffsets);

  // ── Meshes ─────────────────────────────────────────────────────────────
  const meshOffsets = scene.meshes.map((mesh) => {
    const vertsOff = fb.Mesh.createVerticesVector(builder, mesh.vertices);
    const idxOff = fb.Mesh.createIndicesVector(builder, mesh.indices);
    const boneIdxData = mesh.boneBindings
      ? mesh.boneBindings.map((id) => boneIndex.get(id) ?? 0)
      : [];
    const boneIdxOff = boneIdxData.length
      ? fb.Mesh.createBoneIndicesVector(builder, boneIdxData)
      : 0;
    const weightsOff = mesh.weights
      ? fb.Mesh.createWeightsVector(builder, mesh.weights)
      : 0;
    fb.Mesh.startMesh(builder);
    fb.Mesh.addVertices(builder, vertsOff);
    fb.Mesh.addIndices(builder, idxOff);
    if (boneIdxOff) fb.Mesh.addBoneIndices(builder, boneIdxOff);
    if (weightsOff) fb.Mesh.addWeights(builder, weightsOff);
    return fb.Mesh.endMesh(builder);
  });
  const meshesVec = fb.Scene.createMeshesVector(builder, meshOffsets);

  // ── Slots ──────────────────────────────────────────────────────────────
  const slotOffsets = scene.slots.map((slot) => {
    const nameOff = builder.createString(slot.name);
    const attachIdx =
      slot.defaultAttachmentId == null
        ? -1
        : (meshIndex.get(slot.defaultAttachmentId) ?? -1);
    fb.Slot.startSlot(builder);
    fb.Slot.addName(builder, nameOff);
    fb.Slot.addDefaultAttachment(builder, attachIdx);
    fb.Slot.addBlendMode(builder, BLEND_MODE_MAP[slot.blendMode]);
    fb.Slot.addColor(
      builder,
      packColorRGBA(slot.color.r, slot.color.g, slot.color.b, slot.color.a),
    );
    return fb.Slot.endSlot(builder);
  });
  const slotsVec = fb.Scene.createSlotsVector(builder, slotOffsets);

  // ── Animations ─────────────────────────────────────────────────────────
  const animationOffsets = scene.animations.map((anim) =>
    writeAnimation(builder, anim, scene, boneIndex, meshIndex),
  );
  const animsVec = fb.Scene.createAnimationsVector(builder, animationOffsets);

  // ── State machine ──────────────────────────────────────────────────────
  const smOff = writeStateMachine(builder, scene.stateMachine, stateIndex, animationIndex);

  // ── Header ─────────────────────────────────────────────────────────────
  const headerOff = fb.Header.createHeader(
    builder,
    0x53324400,
    options.version ?? scene.header.version,
    options.flags ?? scene.header.flags,
  );

  // ── Atlas ──────────────────────────────────────────────────────────────
  const atlasFilenameOff = builder.createString(scene.atlas.filename);
  fb.AtlasRef.startAtlasRef(builder);
  fb.AtlasRef.addFilename(builder, atlasFilenameOff);
  fb.AtlasRef.addWidth(builder, scene.atlas.width);
  fb.AtlasRef.addHeight(builder, scene.atlas.height);
  fb.AtlasRef.addFormat(builder, scene.atlas.format);
  const atlasOff = fb.AtlasRef.endAtlasRef(builder);

  // ── Scene root ─────────────────────────────────────────────────────────
  fb.Scene.startScene(builder);
  fb.Scene.addHeader(builder, headerOff);
  fb.Scene.addAtlas(builder, atlasOff);
  fb.Scene.addBones(builder, bonesVec);
  fb.Scene.addMeshes(builder, meshesVec);
  fb.Scene.addSlots(builder, slotsVec);
  fb.Scene.addAnimations(builder, animsVec);
  fb.Scene.addStateMachine(builder, smOff);
  const sceneOff = fb.Scene.endScene(builder);

  fb.Scene.finishSceneBuffer(builder, sceneOff);
  return builder.asUint8Array();
}

// ── Helpers ────────────────────────────────────────────────────────────────

function indexById<T extends { id: string }>(arr: readonly T[]): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < arr.length; i++) m.set(arr[i]!.id, i);
  return m;
}

function writeKeyframes(
  builder: flatbuffers.Builder,
  keyframes: readonly AuthoringKeyframe[],
  quantize: (kf: AuthoringKeyframe) => Int16Array,
  count: number,
): flatbuffers.Offset {
  // Pre-quantize each keyframe to fixed-4-channel int16 values + tangents.
  fb.BoneTrack.startKeyframesVector(builder, count);
  // FlatBuffers struct vectors are written back-to-front.
  for (let i = keyframes.length - 1; i >= 0; i--) {
    const kf = keyframes[i]!;
    const value = quantize(kf);
    const tIn: [number, number] = [
      quantizeI8Tangent(kf.tangentIn?.[0] ?? 0),
      quantizeI8Tangent(kf.tangentIn?.[1] ?? 0),
    ];
    const tOut: [number, number] = [
      quantizeI8Tangent(kf.tangentOut?.[0] ?? 0),
      quantizeI8Tangent(kf.tangentOut?.[1] ?? 0),
    ];
    // Write the 16-byte struct inline (little-endian; reverse order).
    builder.pad(1);
    builder.writeInt8(INTERP_MAP[kf.interp]);
    builder.writeInt8(tOut[1]);
    builder.writeInt8(tOut[0]);
    builder.writeInt8(tIn[1]);
    builder.writeInt8(tIn[0]);
    builder.writeInt16(value[3]!);
    builder.writeInt16(value[2]!);
    builder.writeInt16(value[1]!);
    builder.writeInt16(value[0]!);
    builder.writeInt16(quantizeTime(kf.time));
  }
  return builder.endVector();
}

function writeAnimation(
  builder: flatbuffers.Builder,
  anim: AuthoringAnimation,
  scene: AuthoringScene,
  boneIndex: Map<string, number>,
  meshIndex: Map<string, number>,
): flatbuffers.Offset {
  const nameOff = builder.createString(anim.name);

  const boneTrackOffsets = anim.boneTracks.map((t) =>
    writeBoneTrack(builder, t, scene, boneIndex),
  );
  const deformTrackOffsets = anim.deformTracks.map((t) =>
    writeDeformTrack(builder, t, scene, meshIndex),
  );
  const eventTrackOffsets = anim.eventTracks.map((t) => writeEventTrack(builder, t));

  const boneTracksVec = fb.Animation.createBoneTracksVector(builder, boneTrackOffsets);
  const deformTracksVec = fb.Animation.createDeformTracksVector(builder, deformTrackOffsets);
  const eventTracksVec = fb.Animation.createEventTracksVector(builder, eventTrackOffsets);

  fb.Animation.startAnimation(builder);
  fb.Animation.addName(builder, nameOff);
  fb.Animation.addDuration(builder, Math.round(anim.duration * 1000));
  fb.Animation.addBoneTracks(builder, boneTracksVec);
  fb.Animation.addDeformTracks(builder, deformTracksVec);
  fb.Animation.addEventTracks(builder, eventTracksVec);
  return fb.Animation.endAnimation(builder);
}

function writeBoneTrack(
  builder: flatbuffers.Builder,
  track: AuthoringBoneTrack,
  scene: AuthoringScene,
  boneIndex: Map<string, number>,
): flatbuffers.Offset {
  const range = rangeForBoneProperty(track.property, scene.canvas);
  const kfVec = writeKeyframes(
    builder,
    track.keyframes,
    (kf) => quantizeChannels(kf.value, range),
    track.keyframes.length,
  );
  fb.BoneTrack.startBoneTrack(builder);
  fb.BoneTrack.addBoneIdx(builder, boneIndex.get(track.boneId) ?? 0);
  fb.BoneTrack.addProperty(builder, PROPERTY_MAP[track.property]);
  fb.BoneTrack.addKeyframes(builder, kfVec);
  return fb.BoneTrack.endBoneTrack(builder);
}

function writeDeformTrack(
  builder: flatbuffers.Builder,
  track: AuthoringDeformTrack,
  scene: AuthoringScene,
  meshIndex: Map<string, number>,
): flatbuffers.Offset {
  const range = deformRange(scene.canvas);
  const vIdxVec = fb.DeformTrack.createVertexIndicesVector(builder, track.vertexIndices);
  const kfVec = writeKeyframes(
    builder,
    track.keyframes,
    (kf) => quantizeChannels(kf.value, range),
    track.keyframes.length,
  );
  fb.DeformTrack.startDeformTrack(builder);
  fb.DeformTrack.addMeshIdx(builder, meshIndex.get(track.meshId) ?? 0);
  fb.DeformTrack.addVertexIndices(builder, vIdxVec);
  fb.DeformTrack.addKeyframes(builder, kfVec);
  return fb.DeformTrack.endDeformTrack(builder);
}

function writeEventTrack(
  builder: flatbuffers.Builder,
  track: AuthoringEventTrack,
): flatbuffers.Offset {
  const nameOff = builder.createString(track.name);
  const framesOff = fb.EventTrack.createFramesVector(
    builder,
    track.frames.map((s) => quantizeTime(s)),
  );
  fb.EventTrack.startEventTrack(builder);
  fb.EventTrack.addName(builder, nameOff);
  fb.EventTrack.addFrames(builder, framesOff);
  return fb.EventTrack.endEventTrack(builder);
}

function writeStateMachine(
  builder: flatbuffers.Builder,
  sm: AuthoringStateMachine,
  stateIndex: Map<string, number>,
  animationIndex: Map<string, number>,
): flatbuffers.Offset {
  const stateOffsets = sm.states.map((s) => {
    const nameOff = builder.createString(s.name);
    fb.State.startState(builder);
    fb.State.addName(builder, nameOff);
    fb.State.addAnimationIdx(builder, animationIndex.get(s.animationId) ?? 0);
    fb.State.addLoop(builder, s.loop);
    return fb.State.endState(builder);
  });
  const statesVec = fb.StateMachine.createStatesVector(builder, stateOffsets);

  const transitionOffsets = sm.transitions.map((t) => {
    const condOff = builder.createString(t.condition);
    fb.Transition.startTransition(builder);
    fb.Transition.addFrom(builder, stateIndex.get(t.fromStateId) ?? 0);
    fb.Transition.addTo(builder, stateIndex.get(t.toStateId) ?? 0);
    fb.Transition.addDuration(builder, Math.round(t.duration * 1000));
    fb.Transition.addCondition(builder, condOff);
    fb.Transition.addInterruptible(builder, t.interruptible);
    return fb.Transition.endTransition(builder);
  });
  const transitionsVec = fb.StateMachine.createTransitionsVector(builder, transitionOffsets);

  const inputOffsets = sm.inputs.map((inp) => {
    const nameOff = builder.createString(inp.name);
    fb.Input.startInput(builder);
    fb.Input.addName(builder, nameOff);
    fb.Input.addType(builder, INPUT_TYPE_MAP[inp.type]);
    fb.Input.addDefaultValue(builder, inp.defaultValue);
    return fb.Input.endInput(builder);
  });
  const inputsVec = fb.StateMachine.createInputsVector(builder, inputOffsets);

  fb.StateMachine.startStateMachine(builder);
  fb.StateMachine.addStates(builder, statesVec);
  fb.StateMachine.addTransitions(builder, transitionsVec);
  fb.StateMachine.addInputs(builder, inputsVec);
  fb.StateMachine.addDefaultState(
    builder,
    sm.defaultStateId == null ? 0 : (stateIndex.get(sm.defaultStateId) ?? 0),
  );
  return fb.StateMachine.endStateMachine(builder);
}
