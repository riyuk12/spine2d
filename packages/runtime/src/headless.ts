// Headless runtime — used by `@s2d/qa`'s `s2d-bench` CLI.
//
// Same animation behaviour as the GPU Player, but everything GPU-side is
// replaced with a no-op. This MUST produce the same pose/state given the
// same inputs as the GPU runtime, so the implementation shares the
// skeleton + animation + state-machine call sequence exactly.

import {
  AnimationMixer,
  applyPoseToSkeleton,
  createPose,
  type Pose,
} from '@s2d/animation';
import { loadScene, type SceneView } from '@s2d/format';
import {
  createSkeleton,
  getSkinningMatrices,
  SKINNING_FLOATS_PER_BONE,
  solveFK,
  type Skeleton,
} from '@s2d/skeleton';
import { StateMachineRuntime } from '@s2d/state-machine';

export interface HeadlessOptions {
  src: ArrayBuffer | Uint8Array;
  /** Optional default animation to start in (else the SM default state). */
  animation?: string;
}

export interface HeadlessMetrics {
  /** Cumulative simulated time in ms. */
  elapsedMs: number;
  /** Number of ticks executed. */
  ticks: number;
  /** Last skinning matrix buffer (Float32Array, length boneCount × 8). */
  lastBones: Float32Array;
  /** Number of bones. */
  boneCount: number;
}

export interface HeadlessRuntime {
  tick(deltaMs: number): void;
  setInput(name: string, value: number | boolean): void;
  setTime(seconds: number): void;
  metrics(): HeadlessMetrics;
  pose(): Pose;
  skeleton(): Skeleton;
  dispose(): void;
}

export function createHeadlessRuntime(opts: HeadlessOptions): HeadlessRuntime {
  const buf = opts.src;
  const scene: SceneView = loadScene(buf as ArrayBuffer);
  const rawScene = scene as unknown as {
    bones?: unknown[];
    animations?: { id?: string }[];
    stateMachine?: unknown;
  };
  const skeleton = createSkeleton(
    Array.isArray(rawScene.bones)
      ? (rawScene.bones as Parameters<typeof createSkeleton>[0])
      : ([] as Parameters<typeof createSkeleton>[0]),
  );
  const pose = createPose(
    skeleton as unknown as Parameters<typeof createPose>[0],
  );
  const mixer = new AnimationMixer(
    skeleton as unknown as ConstructorParameters<typeof AnimationMixer>[0],
  );
  const bones = new Float32Array(
    skeleton.bones.length * SKINNING_FLOATS_PER_BONE,
  );

  let sm: StateMachineRuntime | null = null;
  if (rawScene.stateMachine) {
    try {
      const animations = rawScene.animations ?? [];
      const samplerFactory = ((id: string) => {
        const anim = animations.find((a) => a.id === id);
        return (anim ?? null) as unknown as never;
      }) as ConstructorParameters<typeof StateMachineRuntime>[2];
      sm = new StateMachineRuntime(
        rawScene.stateMachine as ConstructorParameters<typeof StateMachineRuntime>[0],
        mixer,
        samplerFactory,
      );
    } catch {
      sm = null;
    }
  }

  if (opts.animation && sm) sm.forceState(opts.animation);

  let elapsedMs = 0;
  let ticks = 0;
  let disposed = false;

  return {
    tick(dt: number) {
      if (disposed) return;
      if (sm) sm.tick(dt);
      mixer.tick(dt, pose);
      applyPoseToSkeleton(
        skeleton as unknown as Parameters<typeof applyPoseToSkeleton>[0],
        pose,
      );
      solveFK(skeleton);
      getSkinningMatrices(skeleton, bones);
      elapsedMs += dt;
      ticks++;
    },
    setInput(name, value) {
      sm?.setInput(name, value);
    },
    setTime(_seconds) {
      // Layer-id based — caller is responsible for picking the layer when
      // they need to scrub a specific clip. The headless runtime defaults
      // to driving everything through the state machine.
    },
    metrics() {
      return {
        elapsedMs,
        ticks,
        lastBones: bones,
        boneCount: skeleton.bones.length,
      };
    },
    pose() {
      return pose;
    },
    skeleton() {
      return skeleton;
    },
    dispose() {
      disposed = true;
    },
  };
}
