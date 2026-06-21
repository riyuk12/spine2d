import { describe, expect, it } from 'vitest';
import { loadScene } from '../reader.js';
import { serializeScene } from '../writer.js';
import {
  dequantizeChannels,
  dequantizeTime,
  ROTATION_RANGE,
} from '../quantize.js';
import { buildSampleScene } from './fixtures.js';

describe('serialize → loadScene round-trip', () => {
  it('preserves header, atlas, bones, meshes, slots, and animation structure', () => {
    const scene = buildSampleScene();
    const bytes = serializeScene(scene);

    expect(bytes.byteLength).toBeGreaterThan(0);
    // Magic "S2D " file_identifier is at offset 4..8 in the FlatBuffers header.
    const ident = String.fromCharCode(bytes[4]!, bytes[5]!, bytes[6]!, bytes[7]!);
    expect(ident).toBe('S2D ');

    const view = loadScene(bytes);
    expect(view.version).toBe(2);
    expect(view.flags).toBe(0);

    const root = view.scene;
    const atlas = root.atlas();
    expect(atlas).not.toBeNull();
    expect(atlas!.filename()).toBe('sample.ktx2');
    expect(atlas!.width()).toBe(256);
    expect(atlas!.height()).toBe(256);

    expect(root.bonesLength()).toBe(2);
    const root0 = root.bones(0);
    expect(root0!.name()).toBe('root');
    expect(root0!.parent()).toBe(-1);
    const arm = root.bones(1);
    expect(arm!.name()).toBe('arm');
    expect(arm!.parent()).toBe(0);
    expect(arm!.length()).toBeCloseTo(50);
    const bind = arm!.bindLocalArray();
    expect(bind).not.toBeNull();
    expect(bind!.length).toBe(6);
    expect(Array.from(bind!)).toEqual([1, 0, 50, 0, 1, 0]);

    expect(root.meshesLength()).toBe(1);
    const mesh = root.meshes(0)!;
    expect(Array.from(mesh.verticesArray()!)).toEqual(
      Array.from(scene.meshes[0]!.vertices),
    );
    expect(Array.from(mesh.indicesArray()!)).toEqual([0, 1, 2, 0, 2, 3]);
    expect(Array.from(mesh.weightsArray()!)).toEqual(
      Array.from(scene.meshes[0]!.weights!),
    );

    expect(root.slotsLength()).toBe(1);
    const slot = root.slots(0)!;
    expect(slot.name()).toBe('body');
    expect(slot.defaultAttachment()).toBe(0);
    // White RGBA8 packed.
    expect(slot.color() >>> 0).toBe(0xffffffff);

    expect(root.animationsLength()).toBe(1);
    const anim = root.animations(0)!;
    expect(anim.name()).toBe('idle');
    expect(anim.duration()).toBe(1000);
    expect(anim.boneTracksLength()).toBe(1);
    const track = anim.boneTracks(0)!;
    expect(track.boneIdx()).toBe(1);
    expect(track.property()).toBe(1); // rotate
    expect(track.keyframesLength()).toBe(3);

    // Decode middle keyframe and verify it round-trips within int16 precision.
    const kf = track.keyframes(1)!;
    expect(dequantizeTime(kf.time())).toBeCloseTo(0.5);
    const decoded = dequantizeChannels(
      [kf.value(0), kf.value(1), kf.value(2), kf.value(3)],
      ROTATION_RANGE,
      1,
    );
    expect(decoded[0]).toBeCloseTo(Math.PI / 4, 3);

    // State machine
    const sm = root.stateMachine()!;
    expect(sm.statesLength()).toBe(1);
    expect(sm.states(0)!.name()).toBe('idle');
    expect(sm.inputsLength()).toBe(1);
    expect(sm.inputs(0)!.name()).toBe('speed');
    expect(sm.defaultState()).toBe(0);

    // Event track
    expect(anim.eventTracksLength()).toBe(1);
    const ev = anim.eventTracks(0)!;
    expect(ev.name()).toBe('footstep');
    expect(Array.from(ev.framesArray()!)).toEqual([250, 750]);
  });

  it('rejects buffers with bad magic', async () => {
    const { S2DFormatError } = await import('../reader.js');
    const bad = new Uint8Array(64);
    expect(() => loadScene(bad)).toThrow(S2DFormatError);
  });
});
