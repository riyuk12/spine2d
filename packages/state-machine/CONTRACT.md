# @s2d/state-machine — Contract

Public API surface for module 10 (State Machine) of spine2d. See PLAN.md §10 for
design rationale.

## Scope

- Authoring data model for interactive animation graphs: states, transitions,
  inputs, blend trees.
- Runtime that ticks a machine, evaluates conditions, drives crossfades
  through an `@s2d/animation` `AnimationMixer`.
- Document ↔ binary serialization (string ids ↔ indices) for `@s2d/format`.
- Static validation for editor save-time error reporting.

Out of scope: pose computation (delegated to `@s2d/animation`), file I/O
(delegated to `@s2d/format`), node-graph editor UI.

## Public exports

```ts
import {
  // types
  InputType,
  type Condition, type ConditionGroup,
  type Input, type InputValues,
  type State, type StateMachine, type Transition,

  // blend trees
  evaluateBlendTree1D, evaluateBlendTree2D,
  type BlendTree, type BlendTree1D, type BlendTree2D,
  type BlendTreeNode1D, type BlendTreeNode2D, type BlendResult,

  // conditions
  evaluateCondition, evaluateGroup, forEachLeafCondition, inputIndexMap,

  // runtime
  StateMachineRuntime,
  type RuntimeSnapshot, type SamplerFactory,

  // serialization
  toDocument, fromDocument,
  toBinary, fromBinary,
  type BinaryStateMachine, type BinaryState, type BinaryTransition,
  type BinaryCondition, type BinaryConditionGroup,
  type BinaryBlendTree, type BinaryBlendTree1D, type BinaryBlendTree2D,

  // validation
  validateMachine,
  type ValidationIssue, type Severity,
} from '@s2d/state-machine';
```

## Input model

Three input kinds drive transitions and blend trees:

| Kind      | Value semantics                                                       |
| --------- | --------------------------------------------------------------------- |
| `Bool`    | `0` = false, any non-zero = true. Conditions: `true`, `false`.        |
| `Number`  | Free float. Conditions: `eq`/`neq`/`gt`/`gte`/`lt`/`lte`.             |
| `Trigger` | Edge-fired flag. Condition: `fired`. **Auto-cleared after one tick.** |

Trigger semantics:

- Calling `setInput(name, true)` on a Trigger raises both its trigger flag
  and its numeric value to 1 (so authors can choose either `fired` or `true`
  in their conditions).
- At the end of every `tick()`, every trigger flag is forced back to 0.
- A trigger that fires a transition is cleared as the transition is
  consumed, so subsequent transition evaluation on the same tick won't
  re-fire on the same trigger.

## Condition tree

`ConditionGroup` is the recursive node:

```ts
{ kind: 'and' | 'or', conditions: (Condition | ConditionGroup)[] }
```

Semantics:

- Empty `and` group evaluates to **true**, empty `or` group to **false**.
- Leaf conditions short-circuit: AND stops at the first failing child, OR
  at the first passing child.
- An unknown `inputId` evaluates to **false** at runtime (the validator
  catches typos at edit time).

## Runtime tick contract

Each `StateMachineRuntime.tick(dt)` call performs the following, in order:

1. **Advance the crossfade clock.** If the active crossfade has elapsed past
   its duration, finalize: drop the outgoing layer set, promote the
   incoming set, and clear `inCrossfade`.
2. **Evaluate outgoing transitions** from the current state, sorted by
   descending priority. The first whose condition group passes wins:
   - `duration <= 0`: instantaneous switch (old layers removed, new layer
     set spawned at full weight).
   - `duration > 0`: crossfade — fade old layers to 0, spawn new layers at
     weight 0 and fade them to 1, both via `AnimationMixer.fadeTo`. If the
     transition specifies an `offset`, the new layers' time cursors are set
     via `setTime`.
   - If already in a crossfade, the new transition is only honored when the
     previous transition was marked `interruptible: true`. On interruption
     the fading-in layer set is promoted to primary, then a new crossfade
     begins from there.
3. **Refresh blend trees.** If the current state hosts a blend tree, re-evaluate
   it against the latest input values and update mixer layers. When the
   active node set is unchanged, only weights are touched; when the active
   set changes, layers are removed and respawned.
4. **Auto-consume triggers.** All trigger flags are reset to 0.

The state machine **never computes poses directly**. It interacts with the
mixer through `addLayer`, `removeLayer`, `setWeight`, `setSpeed`,
`setTime`, and `fadeTo`. The mixer (`@s2d/animation`) is the single owner of
the output pose.

## Allocation policy

- `StateMachineRuntime.tick(dt)` makes **no allocations** for the common case
  (current state already running, no transition firing, no blend-tree topology
  change). Scratch arrays for blend-tree evaluation are pre-allocated in the
  constructor.
- Allocating operations (setup-time only): construction, `forceState`,
  transition firing, blend-tree topology changes.
- `validateMachine`, `toBinary`, `fromBinary`, `toDocument`, `fromDocument`
  all allocate freely — they are not hot-path APIs.

## Blend-tree evaluation

`evaluateBlendTree1D(tree, value, out?) → BlendResult`

- Sorts nodes by value, picks the bracketing pair, and lerps.
- Out-of-range values clamp to the nearest endpoint (no extrapolation).
- An input exactly on a node returns just that node with weight 1.

`evaluateBlendTree2D(tree, x, y, out?) → BlendResult`

- Gradient-band / barycentric approach: enumerate triangles, return
  barycentric weights of the first containing triangle.
- One-node tree: that node with weight 1.
- Two-node tree: project onto the segment.
- Outside the convex hull: project onto the closest edge.
- Weights of returned animations always sum to ~1 (subject to FP error).

The runtime always passes a pre-allocated `out` to keep tick allocation-free.

## Crossfade math invariants

For a crossfade of duration `D` from state A to state B started at runtime
time `t₀`, layer weights track linearly:

- at `t = t₀` (tick that fires the transition):  `wA = 1`, `wB = 0`
- at `t = t₀ + D/2`:                              `wA = 0.5`, `wB = 0.5`
- at `t = t₀ + D`:                                `wA = 0`, `wB = 1`

After completion the runtime drops the A layer entirely and B becomes the
new primary at weight 1. Weight ramps are produced by `AnimationMixer.fadeTo`;
the runtime does not poke `weight` directly during a fade.

## Serialization

Two symmetric representations:

- **Document form** is just a `StateMachine` (string ids everywhere). The
  editor serializes this to `.s2dproj`. `toDocument` deep-clones to JSON and
  `fromDocument` parses with light structural validation.
- **Binary form** (`BinaryStateMachine`) replaces every string id with a
  numeric index into the parent collection. State / input / blend-tree
  references are auto-resolved; animation references are looked up against a
  caller-supplied `animationIds: readonly string[]`. This is what
  `@s2d/format` packs into `.s2d`.

Animation ids not present in the lookup are encoded as `-1`. Run
`validateMachine` first to surface that case as a structured error.

## Validation

`validateMachine(machine, animationLibrary)` returns a flat list of
`ValidationIssue`s with `severity` of `'error'` (must fix before runtime is
usable) or `'warning'` (advisory):

| Code                                  | Severity | Trigger                                       |
| ------------------------------------- | -------- | --------------------------------------------- |
| `missing-default-state`               | error    | `defaultStateId` does not exist               |
| `duplicate-state` / `-transition` /   | error    | Repeated ids within a collection              |
| `duplicate-input` / `-blend-tree`     |          |                                               |
| `transition-from-missing`             | error    | `transition.from` unknown                     |
| `transition-to-missing`               | error    | `transition.to` unknown                       |
| `transition-negative-duration`        | error    | `duration < 0`                                |
| `condition-input-missing`             | error    | Condition references a non-existent input id  |
| `state-empty`                         | error    | State has neither animation nor blend tree    |
| `state-conflicting`                   | warning  | State has both — blendTreeId wins             |
| `state-animation-missing`             | error    | `animationId` not in the library              |
| `state-blend-tree-missing`            | error    | `blendTreeId` unknown                         |
| `blend-tree-input-missing`            | error    | Blend tree's input id is unknown              |
| `blend-tree-empty`                    | error    | Blend tree has no nodes                       |
| `blend-tree-node-animation-missing`   | error    | Node references an unknown animation          |
| `state-unreachable`                   | warning  | No transition path from the default state     |

The `animationLibrary` argument accepts `Map`, `Set`, or `string[]`.

## Versioning

Breaking changes to the `StateMachine` shape, condition operator set, or
runtime tick contract require a changeset note and a major bump.

## Test coverage

- `conditions.test.ts` — leaf operators, AND/OR groups, nested recursion, unknown inputs.
- `blend-tree.test.ts` — exact-node return, linear blend, 2D barycentric centroid, outside-hull projection.
- `runtime.test.ts` — startup, forceState, transition firing, priority, crossfade ramp, trigger auto-consume, blend-tree state spawn.
- `serialize.test.ts` — document and binary round-trips including 1D + 2D blend trees.
- `validate.test.ts` — every error code path plus the unreachable-state warning.
