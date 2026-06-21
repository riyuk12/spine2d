import type { AuthoringScene } from '../types.js';

/** Build a small but non-trivial scene with two bones, one skinned mesh, one anim. */
export function buildSampleScene(): AuthoringScene {
  return {
    header: { version: 2, flags: 0 },
    atlas: { filename: 'sample.ktx2', width: 256, height: 256, format: 0 },
    canvas: { width: 800, height: 600 },
    bones: [
      {
        id: 'bone-root',
        name: 'root',
        parentId: null,
        length: 0,
        bindLocal: [1, 0, 0, 0, 1, 0],
      },
      {
        id: 'bone-arm',
        name: 'arm',
        parentId: 'bone-root',
        length: 50,
        bindLocal: [1, 0, 50, 0, 1, 0],
      },
    ],
    meshes: [
      {
        id: 'mesh-body',
        name: 'body',
        vertices: new Float32Array([
          -10, -10, 0, 0,
           10, -10, 1, 0,
           10,  10, 1, 1,
          -10,  10, 0, 1,
        ]),
        indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
        boneBindings: [
          'bone-root', 'bone-arm', 'bone-root', 'bone-root',
          'bone-root', 'bone-arm', 'bone-root', 'bone-root',
          'bone-root', 'bone-arm', 'bone-root', 'bone-root',
          'bone-root', 'bone-arm', 'bone-root', 'bone-root',
        ],
        weights: new Uint8Array([
          200, 55, 0, 0,
          200, 55, 0, 0,
          200, 55, 0, 0,
          200, 55, 0, 0,
        ]),
      },
    ],
    slots: [
      {
        id: 'slot-body',
        name: 'body',
        defaultAttachmentId: 'mesh-body',
        blendMode: 'normal',
        color: { r: 1, g: 1, b: 1, a: 1 },
      },
    ],
    animations: [
      {
        id: 'anim-idle',
        name: 'idle',
        duration: 1.0,
        boneTracks: [
          {
            boneId: 'bone-arm',
            property: 'rotate',
            keyframes: [
              { time: 0, value: [0], interp: 'linear' },
              { time: 0.5, value: [Math.PI / 4], interp: 'linear' },
              { time: 1.0, value: [0], interp: 'linear' },
            ],
          },
        ],
        deformTracks: [],
        eventTracks: [
          { name: 'footstep', frames: [0.25, 0.75] },
        ],
      },
    ],
    stateMachine: {
      states: [{ id: 'state-idle', name: 'idle', animationId: 'anim-idle', loop: true }],
      transitions: [],
      inputs: [
        { id: 'in-speed', name: 'speed', type: 'number', defaultValue: 0 },
      ],
      defaultStateId: 'state-idle',
    },
  };
}
