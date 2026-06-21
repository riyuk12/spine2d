/**
 * Mock scene data — stands in for the future @s2d/document API.
 * Shapes are intentionally close to what the real document model will emit.
 */
import type {
  SceneNode,
  AssetItem,
  AtlasSprite,
  SMState,
  SMTransition,
} from '@s2d/editor-ui';

export const mockHierarchy: SceneNode[] = [
  {
    id: 'character-1',
    name: 'Character',
    kind: 'character',
    children: [
      {
        id: 'bone-root',
        name: 'root',
        kind: 'bone',
        children: [
          {
            id: 'bone-spine',
            name: 'spine',
            kind: 'bone',
            children: [
              { id: 'bone-head', name: 'head', kind: 'bone' },
            ],
          },
        ],
      },
      {
        id: 'slot-group',
        name: 'Slots',
        kind: 'group',
        children: [
          { id: 'slot-body', name: 'body', kind: 'slot' },
          { id: 'slot-head', name: 'head', kind: 'slot' },
          {
            id: 'slot-flag',
            name: 'flag',
            kind: 'slot',
            children: [{ id: 'mesh-flag', name: 'flag.mesh', kind: 'mesh' }],
          },
        ],
      },
    ],
  },
];

export interface MockBone {
  id: string;
  name: string;
  parent: string | null;
}

export interface MockMesh {
  id: string;
  name: string;
  slot: string;
  vertices: number;
}

export interface MockAnimation {
  id: string;
  name: string;
  duration: number;
}

export interface MockScene {
  bones: MockBone[];
  meshes: MockMesh[];
  animations: MockAnimation[];
  stateMachineId: string;
}

export const mockScene: MockScene = {
  bones: [
    { id: 'bone-root', name: 'root', parent: null },
    { id: 'bone-spine', name: 'spine', parent: 'bone-root' },
    { id: 'bone-head', name: 'head', parent: 'bone-spine' },
  ],
  meshes: [{ id: 'mesh-flag', name: 'flag.mesh', slot: 'slot-flag', vertices: 86 }],
  animations: [
    { id: 'anim-idle', name: 'idle', duration: 2 },
    { id: 'anim-walk', name: 'walk', duration: 0.8 },
  ],
  stateMachineId: 'sm-locomotion',
};

export const mockAssets: AssetItem[] = [
  { id: 'a-head', name: 'head.png', width: 256, height: 256 },
  { id: 'a-body', name: 'body.png', width: 320, height: 480 },
  { id: 'a-arm-l', name: 'arm_l.png', width: 96, height: 220 },
  { id: 'a-arm-r', name: 'arm_r.png', width: 96, height: 220 },
  { id: 'a-leg-l', name: 'leg_l.png', width: 110, height: 280 },
  { id: 'a-leg-r', name: 'leg_r.png', width: 110, height: 280 },
  { id: 'a-flag', name: 'flag.png', width: 240, height: 160 },
];

export const mockAtlasWidth = 1024;
export const mockAtlasHeight = 1024;

export const mockAtlasSprites: AtlasSprite[] = [
  { id: 'a-head', name: 'head', x: 8, y: 8, w: 256, h: 256 },
  { id: 'a-body', name: 'body', x: 272, y: 8, w: 320, h: 480 },
  { id: 'a-arm-l', name: 'arm_l', x: 8, y: 272, w: 96, h: 220 },
  { id: 'a-arm-r', name: 'arm_r', x: 112, y: 272, w: 96, h: 220 },
  { id: 'a-leg-l', name: 'leg_l', x: 600, y: 8, w: 110, h: 280 },
  { id: 'a-leg-r', name: 'leg_r', x: 720, y: 8, w: 110, h: 280 },
  { id: 'a-flag', name: 'flag', x: 600, y: 296, w: 240, h: 160 },
];

export const mockSMStates: SMState[] = [
  { id: 'sm-idle', name: 'idle', x: 40, y: 60, entry: true },
  { id: 'sm-walk', name: 'walk', x: 220, y: 60 },
  { id: 'sm-run', name: 'run', x: 400, y: 60 },
  { id: 'sm-jump', name: 'jump', x: 220, y: 180 },
];

export const mockSMTransitions: SMTransition[] = [
  { id: 't1', fromId: 'sm-idle', toId: 'sm-walk', label: 'speed > 0.1' },
  { id: 't2', fromId: 'sm-walk', toId: 'sm-run', label: 'speed > 0.6' },
  { id: 't3', fromId: 'sm-walk', toId: 'sm-idle', label: 'speed < 0.05' },
  { id: 't4', fromId: 'sm-idle', toId: 'sm-jump', label: 'jump' },
  { id: 't5', fromId: 'sm-jump', toId: 'sm-idle', label: 'grounded' },
];
