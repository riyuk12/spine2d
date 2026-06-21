# @s2d/animation — Contract

Public API surface for module 9 (Animation System) of spine2d. See PLAN.md §9 for design rationale.

## Scope

- Timeline-driven property animation
- Multi-layer weighted blending with per-bone masks
- Keyframe quantization (compress/decompress) and redundant-keyframe culling
- Sparse deform-track sampling
- Event channel dispatch
- Pose I/O against the skeleton package

Out of scope: the state machine (`@s2d/state-machine`), curve-editor UI, file-format IO (delegated to `@s2d/format`).

## Public exports

```ts
import {
  // types
  TrackType, Interp,
  Animation, Track, Keyframe, Pose,
  BONE_STRIDE, BONE_TX, BONE_TY, BONE_COS, BONE_SIN, BONE_SX, BONE_SY,
  // sampler / mixer
  AnimationSampler,
  AnimationMixer,
  BoneMask,
  // events
  EventEmitter, EventListener, EventTrack,
  // pose
  createPose, applyPoseToSkeleton,
  // bezier
  bezierEase, precomputeBezier, evalPrecomputed, BezierCoefficients,
  // encoding
  compressTrack, decompressTrack, dropRedundantKeyframes,
  CompressedTrack, PropertyRange,
  // deform
  sampleDeform, DeformTrack,
  // skeleton structural type
  SkeletonLike, BoneLike,
} from '@s2d/animation';
```

## Data layout invariants

### `Pose`

| Field             | Type           | Size              |
| ----------------- | -------------- | ----------------- |
| `bonesLocal`      | `Float32Array` | 6 × boneCount     |
| `slotColors`      | `Uint32Array`  | slotCount         |
| `slotAttachments` | `Int16Array`   | slotCount (−1 = none) |
| `drawOrder`       | `Uint16Array`  | drawOrderLength   |

Bone slice layout (offsets exported as constants):

```
[ tx, ty, rotCos, rotSin, sx, sy ]
```

We store rotation as a `(cos, sin)` unit pair instead of a `mat3` to keep keyframe storage compact and to make blending well-defined (slerp by lerp + renormalize on the unit circle). `applyPoseToSkeleton` expands to a column-major `mat3` and writes into `bone.local`, flipping `bone.dirty = true`.

### `Track` / `Keyframe`

- `time` in **milliseconds** (uint16 capacity, max 65.535s per clip).
- `value` is a `Float32Array` of 1–4 floats (or N for deform tracks).
- Bezier tangents follow the CSS `cubic-bezier(x1,y1,x2,y2)` convention: `tangentOut = (x1, y1)` on the starting keyframe, `tangentIn = (x2, y2)` on that same keyframe (representing the curve into the next key).
- Keyframes within a track **must be sorted ascending by time**.

## Hot-path guarantees

`AnimationSampler.sample(time, outPose)`:

- **Zero allocations.** Per-track cursor advance is O(1) for sequential playback; backward sampling auto-seeks via O(log n) binary search.
- Internal bezier coefficients are precomputed and cached on first use per `(track, keyframe)`.

`AnimationMixer.tick(dt, outPose)`:

- **Zero allocations** after the first call. Each layer has a pre-allocated scratch `Pose`. The mixer also pre-allocates a single weight-sum `Float32Array` sized to the bone count (lazily on first tick).

Allocating APIs (setup-time only): `createPose`, `addLayer`, `BoneMask.setSubtree`, all of `compressTrack` / `decompressTrack` / `dropRedundantKeyframes`.

## Interpolation semantics

| `Interp`   | Behaviour                                                                  |
| ---------- | -------------------------------------------------------------------------- |
| `Stepped`  | Hold previous keyframe value until the next.                                |
| `Linear`   | Componentwise lerp. Rotation tracks use shortest-arc angular lerp.         |
| `Bezier`   | CSS cubic-bezier easing on normalized `t`, then componentwise lerp.        |

Rotation tracks use shortest-arc semantics in the sampler (radian delta wrapped into `[-π, π]`) so a 170° → −170° transition crosses ±180° rather than going the long way.

## Blending

`AnimationMixer.blend()`:

1. Pose is reset to identity (`tx=ty=0, cos=1, sin=0, sx=sy=1`).
2. For each layer with positive weight: bone weight = `layerWeight × maskWeight`. Deltas from identity are accumulated.
3. After all layers, identity is re-added and the rotation `(cos, sin)` pair is renormalized to length 1, yielding a proper short-arc blend.

This is intentionally additive-with-identity rather than normalized weighted average — it matches Spine/Unity layered animation semantics where overdriven weights amplify motion.

## Crossfade

`mixer.crossfade(fromId, toId, durationMs)` is shorthand for:

```ts
mixer.fadeTo(fromId, 0, durationMs);
mixer.fadeTo(toId, 1, durationMs);
```

Fade progress advances each `tick(dt, ...)` and clamps cleanly at `durationMs`.

## Events

Events fire once per cross — the sampler emits any event `e` with `prevTime < e.time <= currentTime`. Backward time motion auto-triggers a `seek()` which resets `lastTime`, suppressing duplicate fires.

## Quantization (`compressTrack`)

| Stream     | Type         | Stride per key |
| ---------- | ------------ | -------------- |
| `times`    | `Uint16Array`| 1              |
| `values`   | `Int16Array` | `componentCount` |
| `tangents` | `Int8Array`  | 4 (inX, inY, outX, outY) |
| `interp`   | `Uint8Array` | 1              |

Values are quantized linearly across the caller-supplied `PropertyRange` to the full `int16` range. The `PropertyRange` is stored on the `CompressedTrack` and required for `decompressTrack`.

`dropRedundantKeyframes(track, eps)` removes any interior `Linear`/`Stepped` keyframe whose value can be linearly reconstructed from its neighbours within `eps` per component. Bezier-eased keyframes are always preserved.

## Skeleton dependency

We consume a structural `SkeletonLike` shape (see `skeleton-shim.ts`). The real `@s2d/skeleton` package's `Skeleton` interface must remain assignable to this shape. Specifically:

```ts
interface SkeletonLike {
  bones: { parent: number; name: string; local?: Float32Array; dirty?: boolean }[];
  slots?: { length: number }[];
  drawOrderLength?: number;
}
```

## Versioning

Breaking changes to the `Pose` layout, `Keyframe` component conventions, or the compressed stream layout require a changeset note and a major bump.

## Test coverage

- `sampler.test.ts` — interpolation, slerp, sequential vs. random equivalence, events.
- `bezier.test.ts` — CSS reference value parity, monotonicity, precomputed match.
- `mixer.test.ts` — weighted blend, crossfade ramps, bone masks.
- `encoding.test.ts` — roundtrip tolerance, redundant-keyframe drop preservation.
- `pose.test.ts` — pose construction, mat3 expansion, dirty marking.
- `deform.test.ts` — sparse vertex write.
