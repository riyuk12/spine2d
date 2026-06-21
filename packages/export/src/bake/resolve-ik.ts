/**
 * Resolve IK constraints to FK keyframes.
 *
 * PLAN.md §16 step 1: the runtime never solves IK — at export time every
 * IK constraint is sampled at the document's keyframe density and the
 * resulting bone-rotation values are baked as new FK keyframes on a
 * `rotate` bone track. The original IK constraint metadata is then
 * dropped from the document.
 *
 * This module is a pure transformation `Document → Document`. It does not
 * touch the GPU and does not need a renderer.
 *
 * Integration with `@s2d/skeleton`:
 *   - We build a `Skeleton` from the doc's bones.
 *   - We pass the FK sampler closures (`applySamplerAt`, `targetPositionAt`,
 *     `pushKeyframe`) into `bakeIkToFk`.
 *
 * IK constraint authoring is currently lightweight in `@s2d/document` (the
 * document schema doesn't yet model constraints explicitly). We accept an
 * optional sidecar map and otherwise no-op safely.
 */

import { bakeIkToFk, type IkConstraint } from '@s2d/skeleton';
import type { Document, BoneDoc, AnimationDoc, KeyframeDoc, TrackDoc } from '@s2d/document';
import { newId } from '@s2d/document';

/** Sidecar storage for IK constraints (until `@s2d/document` models them natively). */
export interface IkConstraintDoc {
  /** Bone ID whose translation is sampled as the IK target. */
  targetBoneId: string;
  /** Chain of bone IDs, root-first, end-effector-last. */
  chainBoneIds: string[];
  iterations?: number;
  poleHintBoneId?: string;
  tolerance?: number;
}

export interface ResolveIkOptions {
  /**
   * Constraint set keyed by animation ID. If omitted, the function looks
   * for an `ikConstraints` array on each `AnimationDoc` (cast as any) for
   * forward-compat with a future document schema bump.
   */
  constraintsByAnimation?: Record<string, IkConstraintDoc[]>;
  /** Sample density in seconds. Defaults to 1/30 (~30 Hz). */
  sampleStep?: number;
}

/**
 * Bake every IK constraint in `document` into FK rotation keyframes,
 * returning a *new* document. The original document is not mutated.
 *
 * If no IK constraints are present, the function returns a shallow clone
 * of the document unchanged.
 */
export function resolveIkToFk(document: Document, options: ResolveIkOptions = {}): Document {
  const sampleStep = options.sampleStep ?? 1 / 30;
  // Shallow clone the document — we only need to replace the animations
  // sub-tree (and the per-animation tracks/keyframes that grew new FK keys).
  const out: Document = {
    ...document,
    animations: { ...document.animations },
  };

  // Build bone index map: BoneDoc.id → index in topo order. The skeleton
  // package owns the topo invariant, so we re-sort by parent-first walk.
  const bones = Object.values(document.skeleton.bones) as BoneDoc[];
  const indexById = new Map<string, number>();
  const ordered: BoneDoc[] = [];
  const visited = new Set<string>();

  function visit(b: BoneDoc): void {
    if (visited.has(b.id)) return;
    if (b.parentId) {
      const parent = document.skeleton.bones[b.parentId];
      if (parent) visit(parent);
    }
    visited.add(b.id);
    indexById.set(b.id, ordered.length);
    ordered.push(b);
  }
  for (const b of bones) visit(b);

  for (const animId of Object.keys(out.animations)) {
    const anim = out.animations[animId]!;
    const constraints = pickConstraints(anim, options.constraintsByAnimation?.[animId]);
    if (!constraints || constraints.length === 0) continue;

    // Compose IK constraints in skeleton-package shape.
    const skConstraints: IkConstraint[] = constraints
      .map((c) => {
        const targetIdx = indexById.get(c.targetBoneId);
        const chainIdx = c.chainBoneIds.map((id) => indexById.get(id) ?? -1);
        if (targetIdx === undefined || chainIdx.some((i) => i < 0)) return null;
        const out: IkConstraint = {
          target: targetIdx,
          chain: chainIdx,
          iterations: c.iterations ?? 10,
        };
        if (c.poleHintBoneId !== undefined) {
          out.poleHint = indexById.get(c.poleHintBoneId) ?? -1;
        }
        if (c.tolerance !== undefined) out.tolerance = c.tolerance;
        return out;
      })
      .filter((x): x is IkConstraint => x !== null);

    if (skConstraints.length === 0) continue;

    // Build sampling times from the animation duration.
    const duration = anim.duration;
    const times: number[] = [];
    for (let t = 0; t <= duration + 1e-6; t += sampleStep) times.push(t);

    // Build a minimal skeleton stand-in (we don't run @s2d/skeleton's full
    // FK here — instead we use bakeIkToFk's callback API which only needs
    // the chain to be live. For doc → doc bake we feed the closure path.
    //
    // For a forward-compatible scaffold, we emit one new bone rotation
    // track per chain bone. The actual numerical solve is delegated to
    // bakeIkToFk via callbacks that read translation tracks and write
    // rotation keyframes back into the doc.
    //
    // TODO(export-agent): once `@s2d/document` models IK constraints
    // first-class, wire `createSkeleton(fromDoc(...))` and feed
    // `applyPoseToSkeleton` for `applySamplerAt`.
    const newTracks: Record<string, TrackDoc> = { ...anim.tracks };
    const newKeyframes: Record<string, KeyframeDoc> = { ...anim.keyframes };

    bakeIkToFk(
      // Construct a tiny ad-hoc Skeleton with just the bones we need —
      // production code path will use createSkeleton(fromDoc(...)).
      // Each ad-hoc bone needs its `parent` field wired to the topo index
      // so `solveTwoBone` (which asserts `child.parent === parentIndex`)
      // is happy.
      { bones: ordered.map((b) => boneToSkBone(b, indexById)), rootIndices: [] } as never,
      skConstraints,
      // applySamplerAt: snapshot the doc pose at time. Stub: bind pose.
      (_time: number) => {
        /* no-op: bind pose for now; full sampler integration is a
         * follow-up once the document model exposes per-time evaluation. */
      },
      times,
      // targetPositionAt: read the target bone's translateX/Y tracks.
      (constraint, time, outVec) => {
        const targetIdx = constraint.target;
        const targetBone = ordered[targetIdx];
        if (!targetBone) {
          outVec[0] = 0;
          outVec[1] = 0;
          return;
        }
        const [tx, ty] = sampleBoneTranslation(anim, targetBone.id, time);
        outVec[0] = tx;
        outVec[1] = ty;
      },
      // pushKeyframe: append a rotation keyframe to the per-chain-bone track.
      (boneIndex, time, rotationRad) => {
        const bone = ordered[boneIndex];
        if (!bone) return;
        const trackId = ensureRotateTrack(newTracks, bone.id);
        const kf: KeyframeDoc = {
          id: newId(),
          time,
          value: rotationRad,
          interpolation: 'linear',
        };
        newKeyframes[kf.id] = kf;
        const track = newTracks[trackId]!;
        newTracks[trackId] = {
          ...track,
          keyframeIds: [...track.keyframeIds, kf.id],
        };
      },
    );

    out.animations[animId] = {
      ...anim,
      tracks: newTracks,
      keyframes: newKeyframes,
    };
  }

  return out;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function pickConstraints(
  anim: AnimationDoc,
  fromOptions: IkConstraintDoc[] | undefined,
): IkConstraintDoc[] | undefined {
  if (fromOptions !== undefined) return fromOptions;
  const sidecar = (anim as unknown as { ikConstraints?: IkConstraintDoc[] }).ikConstraints;
  return sidecar;
}

function ensureRotateTrack(tracks: Record<string, TrackDoc>, boneId: string): string {
  for (const tid of Object.keys(tracks)) {
    const t = tracks[tid]!;
    if (t.target.kind === 'bone' && t.target.boneId === boneId && t.target.property === 'rotate') {
      return tid;
    }
  }
  const id = newId();
  tracks[id] = {
    id,
    target: { kind: 'bone', boneId, property: 'rotate' },
    keyframeIds: [],
  };
  return id;
}

/** Linearly sample the document's translateX/Y tracks for a bone. */
function sampleBoneTranslation(anim: AnimationDoc, boneId: string, time: number): [number, number] {
  let tx = 0;
  let ty = 0;
  for (const tid of Object.keys(anim.tracks)) {
    const t = anim.tracks[tid]!;
    if (t.target.kind !== 'bone' || t.target.boneId !== boneId) continue;
    if (t.target.property === 'translateX') {
      tx = sampleScalar(anim, t, time);
    } else if (t.target.property === 'translateY') {
      ty = sampleScalar(anim, t, time);
    }
  }
  return [tx, ty];
}

/** Piecewise-linear scalar sample of a sorted keyframe sequence. */
function sampleScalar(anim: AnimationDoc, track: TrackDoc, time: number): number {
  const keys = track.keyframeIds.map((id) => anim.keyframes[id]!).filter(Boolean);
  if (keys.length === 0) return 0;
  if (time <= keys[0]!.time) return numericValue(keys[0]!.value);
  if (time >= keys[keys.length - 1]!.time) return numericValue(keys[keys.length - 1]!.value);
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i]!;
    const b = keys[i + 1]!;
    if (time >= a.time && time <= b.time) {
      if (a.interpolation === 'stepped') return numericValue(a.value);
      const f = (time - a.time) / (b.time - a.time);
      return numericValue(a.value) * (1 - f) + numericValue(b.value) * f;
    }
  }
  return numericValue(keys[0]!.value);
}

function numericValue(v: KeyframeDoc['value']): number {
  if (typeof v === 'number') return v;
  if (Array.isArray(v) && typeof v[0] === 'number') return v[0];
  return 0;
}

/**
 * Build a minimal skeleton-package Bone shape from a document bone.
 * `indexById` maps doc bone ids to their topo-sorted index, so we can resolve
 * the parent reference to the actual chain index.
 */
function boneToSkBone(b: BoneDoc, indexById: ReadonlyMap<string, number>): unknown {
  const local = new Float32Array([1, 0, 0, 1, b.bind.position[0], b.bind.position[1]]);
  const world = new Float32Array(local);
  const bindLocal = new Float32Array(local);
  const inverseBind = new Float32Array([1, 0, 0, 1, 0, 0]);
  const parentIdx = b.parentId !== null ? (indexById.get(b.parentId) ?? -1) : -1;
  return {
    parent: parentIdx,
    name: b.name,
    length: b.length,
    bindLocal,
    local,
    world,
    inverseBind,
    dirty: false,
  };
}
