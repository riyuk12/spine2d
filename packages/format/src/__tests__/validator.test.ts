import { describe, expect, it } from 'vitest';
import { validateScene } from '../validator.js';
import { buildSampleScene } from './fixtures.js';

describe('validateScene', () => {
  it('passes a well-formed scene', () => {
    const result = validateScene(buildSampleScene());
    expect(result.ok).toBe(true);
    expect(result.issues.filter((i) => i.severity === 'error')).toHaveLength(0);
  });

  it('flags an unknown bone parent', () => {
    const scene = buildSampleScene();
    scene.bones[1]!.parentId = 'no-such-bone';
    const result = validateScene(scene);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'BONE_PARENT_UNKNOWN')).toBe(true);
  });

  it('flags weights that do not sum to ~255', () => {
    const scene = buildSampleScene();
    scene.meshes[0]!.weights = new Uint8Array([
      100, 100, 0, 0,
      200, 55, 0, 0,
      200, 55, 0, 0,
      200, 55, 0, 0,
    ]);
    const result = validateScene(scene);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'MESH_WEIGHTS_SUM')).toBe(true);
  });

  it('flags NaN vertices', () => {
    const scene = buildSampleScene();
    scene.meshes[0]!.vertices[0] = Number.NaN;
    const result = validateScene(scene);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'MESH_VERTEX_NAN')).toBe(true);
  });

  it('flags an orphan slot pointing at a missing attachment', () => {
    const scene = buildSampleScene();
    scene.slots[0]!.defaultAttachmentId = 'no-mesh';
    const result = validateScene(scene);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'SLOT_ORPHAN')).toBe(true);
  });

  it('flags an animation track referencing an unknown bone', () => {
    const scene = buildSampleScene();
    scene.animations[0]!.boneTracks[0]!.boneId = 'missing';
    const result = validateScene(scene);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'ANIM_BONE_UNKNOWN')).toBe(true);
  });

  it('flags unsorted keyframes', () => {
    const scene = buildSampleScene();
    scene.animations[0]!.boneTracks[0]!.keyframes = [
      { time: 0.5, value: [0], interp: 'linear' },
      { time: 0.1, value: [0], interp: 'linear' },
    ];
    const result = validateScene(scene);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'KF_TIME_UNSORTED')).toBe(true);
  });

  it('flags a bone cycle', () => {
    const scene = buildSampleScene();
    scene.bones[0]!.parentId = 'bone-arm';
    const result = validateScene(scene);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'BONE_CYCLE')).toBe(true);
  });
});
