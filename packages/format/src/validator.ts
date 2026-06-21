/**
 * Authoring-scene validator.
 *
 * Catches the classes of malformedness that would otherwise corrupt the
 * binary export or break the runtime:
 *
 *   * bone parent ids point at existing bones (and there are no cycles)
 *   * per-vertex skinning weights sum to ~255 (±2 tolerance)
 *   * animation tracks reference live bone / mesh ids
 *   * no NaN / Infinity in numeric arrays
 *   * no orphan slots (every slot's default attachment exists)
 *   * keyframe times monotonic and within MAX_KEYFRAME_TIME_MS
 *   * state machine transitions reference live states
 */

import { MAX_KEYFRAME_TIME_MS } from './quantize.js';
import type {
  AuthoringScene,
  ValidationIssue,
  ValidationResult,
} from './types.js';

export function validateScene(scene: AuthoringScene): ValidationResult {
  const issues: ValidationIssue[] = [];
  const err = (code: string, message: string, path?: string): void => {
    issues.push(path === undefined
      ? { severity: 'error', code, message }
      : { severity: 'error', code, message, path });
  };
  const warn = (code: string, message: string, path?: string): void => {
    issues.push(path === undefined
      ? { severity: 'warning', code, message }
      : { severity: 'warning', code, message, path });
  };

  // ── Bones ────────────────────────────────────────────────────────────
  const boneIds = new Set(scene.bones.map((b) => b.id));
  if (boneIds.size !== scene.bones.length) {
    err('BONE_DUPLICATE_ID', 'duplicate bone IDs detected', 'bones');
  }
  scene.bones.forEach((bone, i) => {
    if (bone.parentId !== null && !boneIds.has(bone.parentId)) {
      err(
        'BONE_PARENT_UNKNOWN',
        `bone "${bone.name}" parentId ${bone.parentId} not found`,
        `bones[${i}].parentId`,
      );
    }
    if (!Number.isFinite(bone.length) || bone.length < 0) {
      err('BONE_BAD_LENGTH', `bone "${bone.name}" has invalid length`, `bones[${i}].length`);
    }
    if (bone.bindLocal.length !== 6 || bone.bindLocal.some((v) => !Number.isFinite(v))) {
      err(
        'BONE_BAD_BINDLOCAL',
        `bone "${bone.name}" bindLocal must be 6 finite floats`,
        `bones[${i}].bindLocal`,
      );
    }
  });
  detectBoneCycles(scene, err);

  // ── Meshes ───────────────────────────────────────────────────────────
  const meshIds = new Set(scene.meshes.map((m) => m.id));
  scene.meshes.forEach((mesh, i) => {
    const vertCount = Math.floor(mesh.vertices.length / 4);
    if (mesh.vertices.length % 4 !== 0) {
      err(
        'MESH_VERTEX_STRIDE',
        `mesh ${mesh.id} vertices length ${mesh.vertices.length} not divisible by 4`,
        `meshes[${i}].vertices`,
      );
    }
    if (mesh.indices.length % 3 !== 0) {
      err(
        'MESH_INDEX_STRIDE',
        `mesh ${mesh.id} indices length ${mesh.indices.length} not divisible by 3`,
        `meshes[${i}].indices`,
      );
    }
    for (let j = 0; j < mesh.indices.length; j++) {
      const idx = mesh.indices[j]!;
      if (idx >= vertCount) {
        err(
          'MESH_INDEX_OOB',
          `mesh ${mesh.id} index[${j}]=${idx} out of range (verts=${vertCount})`,
          `meshes[${i}].indices[${j}]`,
        );
        break;
      }
    }
    for (let j = 0; j < mesh.vertices.length; j++) {
      if (!Number.isFinite(mesh.vertices[j]!)) {
        err('MESH_VERTEX_NAN', `mesh ${mesh.id} vertex[${j}] is NaN/Inf`, `meshes[${i}].vertices`);
        break;
      }
    }

    if (mesh.boneBindings || mesh.weights) {
      if (!mesh.boneBindings || !mesh.weights) {
        err(
          'MESH_SKIN_PARTIAL',
          `mesh ${mesh.id} must provide both boneBindings and weights`,
          `meshes[${i}]`,
        );
      } else {
        if (mesh.boneBindings.length !== vertCount * 4) {
          err(
            'MESH_BONEBINDINGS_LENGTH',
            `mesh ${mesh.id} boneBindings ${mesh.boneBindings.length} != verts*4 (${vertCount * 4})`,
            `meshes[${i}].boneBindings`,
          );
        }
        if (mesh.weights.length !== vertCount * 4) {
          err(
            'MESH_WEIGHTS_LENGTH',
            `mesh ${mesh.id} weights ${mesh.weights.length} != verts*4 (${vertCount * 4})`,
            `meshes[${i}].weights`,
          );
        } else {
          for (let v = 0; v < vertCount; v++) {
            const sum =
              (mesh.weights[v * 4 + 0] ?? 0) +
              (mesh.weights[v * 4 + 1] ?? 0) +
              (mesh.weights[v * 4 + 2] ?? 0) +
              (mesh.weights[v * 4 + 3] ?? 0);
            if (Math.abs(sum - 255) > 2) {
              err(
                'MESH_WEIGHTS_SUM',
                `mesh ${mesh.id} vertex ${v} weight sum ${sum} ≉ 255`,
                `meshes[${i}].weights[${v}]`,
              );
              break;
            }
          }
          for (const bid of mesh.boneBindings) {
            if (!boneIds.has(bid)) {
              err(
                'MESH_BONE_UNKNOWN',
                `mesh ${mesh.id} references unknown bone ${bid}`,
                `meshes[${i}].boneBindings`,
              );
              break;
            }
          }
        }
      }
    }
  });

  // ── Slots ────────────────────────────────────────────────────────────
  const slotIds = new Set<string>();
  scene.slots.forEach((slot, i) => {
    if (slotIds.has(slot.id)) {
      err('SLOT_DUPLICATE_ID', `duplicate slot id ${slot.id}`, `slots[${i}]`);
    }
    slotIds.add(slot.id);
    if (slot.defaultAttachmentId !== null && !meshIds.has(slot.defaultAttachmentId)) {
      err(
        'SLOT_ORPHAN',
        `slot "${slot.name}" default attachment ${slot.defaultAttachmentId} not found`,
        `slots[${i}].defaultAttachmentId`,
      );
    }
    const { r, g, b, a } = slot.color;
    for (const c of [r, g, b, a]) {
      if (!Number.isFinite(c) || c < 0 || c > 1) {
        warn(
          'SLOT_COLOR_RANGE',
          `slot "${slot.name}" color channel out of 0..1`,
          `slots[${i}].color`,
        );
        break;
      }
    }
  });

  // ── Animations ───────────────────────────────────────────────────────
  const animIds = new Set<string>();
  scene.animations.forEach((anim, i) => {
    if (animIds.has(anim.id)) {
      err('ANIM_DUPLICATE_ID', `duplicate animation id ${anim.id}`, `animations[${i}]`);
    }
    animIds.add(anim.id);

    if (!Number.isFinite(anim.duration) || anim.duration < 0) {
      err('ANIM_BAD_DURATION', `animation "${anim.name}" bad duration`, `animations[${i}].duration`);
    }

    anim.boneTracks.forEach((track, j) => {
      if (!boneIds.has(track.boneId)) {
        err(
          'ANIM_BONE_UNKNOWN',
          `animation "${anim.name}" boneTrack references unknown bone ${track.boneId}`,
          `animations[${i}].boneTracks[${j}].boneId`,
        );
      }
      validateKeyframes(track.keyframes, `animations[${i}].boneTracks[${j}]`, err);
    });

    anim.deformTracks.forEach((track, j) => {
      if (!meshIds.has(track.meshId)) {
        err(
          'ANIM_MESH_UNKNOWN',
          `animation "${anim.name}" deformTrack references unknown mesh ${track.meshId}`,
          `animations[${i}].deformTracks[${j}].meshId`,
        );
      }
      validateKeyframes(track.keyframes, `animations[${i}].deformTracks[${j}]`, err);
    });

    anim.eventTracks.forEach((track, j) => {
      for (let k = 0; k < track.frames.length; k++) {
        const t = track.frames[k]!;
        if (!Number.isFinite(t) || t < 0) {
          err(
            'EVENT_TIME_NAN',
            `event "${track.name}" frame[${k}] invalid`,
            `animations[${i}].eventTracks[${j}].frames[${k}]`,
          );
          break;
        }
        if (t * 1000 > MAX_KEYFRAME_TIME_MS) {
          err(
            'EVENT_TIME_OVERFLOW',
            `event "${track.name}" frame[${k}]=${t}s exceeds clip limit`,
            `animations[${i}].eventTracks[${j}].frames[${k}]`,
          );
          break;
        }
      }
    });
  });

  // ── State machine ────────────────────────────────────────────────────
  const stateIds = new Set(scene.stateMachine.states.map((s) => s.id));
  scene.stateMachine.states.forEach((s, i) => {
    if (!animIds.has(s.animationId)) {
      err(
        'STATE_ANIM_UNKNOWN',
        `state "${s.name}" references unknown animation ${s.animationId}`,
        `stateMachine.states[${i}].animationId`,
      );
    }
  });
  scene.stateMachine.transitions.forEach((t, i) => {
    if (!stateIds.has(t.fromStateId)) {
      err(
        'TRANS_FROM_UNKNOWN',
        `transition.from ${t.fromStateId} not found`,
        `stateMachine.transitions[${i}].fromStateId`,
      );
    }
    if (!stateIds.has(t.toStateId)) {
      err(
        'TRANS_TO_UNKNOWN',
        `transition.to ${t.toStateId} not found`,
        `stateMachine.transitions[${i}].toStateId`,
      );
    }
  });
  if (
    scene.stateMachine.defaultStateId !== null &&
    !stateIds.has(scene.stateMachine.defaultStateId)
  ) {
    err(
      'SM_DEFAULT_UNKNOWN',
      `state machine defaultStateId ${scene.stateMachine.defaultStateId} not found`,
      'stateMachine.defaultStateId',
    );
  }

  return {
    ok: !issues.some((i) => i.severity === 'error'),
    issues,
  };
}

function validateKeyframes(
  keyframes: readonly { time: number; value: readonly number[] }[],
  pathPrefix: string,
  err: (code: string, message: string, path?: string) => void,
): void {
  let prev = -Infinity;
  for (let i = 0; i < keyframes.length; i++) {
    const kf = keyframes[i]!;
    if (!Number.isFinite(kf.time) || kf.time < 0) {
      err('KF_TIME_NAN', `keyframe[${i}] time invalid`, `${pathPrefix}.keyframes[${i}].time`);
      return;
    }
    if (kf.time * 1000 > MAX_KEYFRAME_TIME_MS) {
      err(
        'KF_TIME_OVERFLOW',
        `keyframe[${i}] time ${kf.time}s exceeds clip limit`,
        `${pathPrefix}.keyframes[${i}].time`,
      );
      return;
    }
    if (kf.time < prev) {
      err(
        'KF_TIME_UNSORTED',
        `keyframe[${i}] time ${kf.time} < prev ${prev}`,
        `${pathPrefix}.keyframes[${i}].time`,
      );
      return;
    }
    prev = kf.time;
    for (let c = 0; c < kf.value.length; c++) {
      if (!Number.isFinite(kf.value[c]!)) {
        err(
          'KF_VALUE_NAN',
          `keyframe[${i}] value[${c}] is NaN/Inf`,
          `${pathPrefix}.keyframes[${i}].value[${c}]`,
        );
        return;
      }
    }
  }
}

function detectBoneCycles(
  scene: AuthoringScene,
  err: (code: string, message: string, path?: string) => void,
): void {
  const parentOf = new Map<string, string | null>();
  for (const b of scene.bones) parentOf.set(b.id, b.parentId);

  for (const [id] of parentOf) {
    let cur: string | null | undefined = id;
    const visited = new Set<string>();
    while (cur !== null && cur !== undefined) {
      if (visited.has(cur)) {
        err('BONE_CYCLE', `cycle detected in bone hierarchy starting at ${id}`, `bones`);
        return;
      }
      visited.add(cur);
      cur = parentOf.get(cur) ?? null;
    }
  }
}
