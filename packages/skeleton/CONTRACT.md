# @s2d/skeleton — Contract

Module 7 of the spine2d motion-graphics editor (PLAN.md §7). Owns the bone
hierarchy, forward kinematics, editor-side inverse kinematics, and the
skinning-matrix packing read by the renderer's bone texture (§4 / §8).

This document is the stable surface that other modules may rely on. Anything
not listed here is internal and may change without a changeset note.

---

## 1. Scope

- **In:** bone data structure; FK solve; IK (editor preview only); skinning
  matrix layout; document/binary serialization; editor structural ops.
- **Out:** rendering, animation sampling, weight painting, runtime IK
  (explicitly excluded per PLAN §0).

---

## 2. Matrix convention

Every `Mat3` field is a **6-float `Float32Array`** holding a 2x3 affine in
the layout

```
index: 0  1  2  3  4   5
value: a  b  c  d  tx  ty
```

representing the 3x3 affine

```
| a  c  tx |
| b  d  ty |
| 0  0  1  |
```

applied to a column vector `[x y 1]^T`. The implicit bottom row is never
stored — saves 33% of skeleton memory and matches `@s2d/math`'s `Mat3`
brand. Skeleton-internal helpers live in `src/internal/mat3.ts` so the
package builds standalone; when `@s2d/math` ships its full Mat3 module the
internal helpers will be replaced with re-exports (no public-API change).

---

## 3. Topological invariant

`Skeleton.bones` is stored in **topological order**: for every bone `i`,
either `bones[i].parent === NO_PARENT` (root) or `bones[i].parent < i`.

Consequences:

- FK is a single forward pass over the array (no recursion, no per-bone
  parent-lookup queue).
- `markDirty(i)` only needs to scan `[i+1, n)` for descendants.
- Removal compaction preserves the invariant.

`createSkeleton` enforces this by topologically re-sorting its input. The
binary form (`fromBin`) requires inputs to already be sorted (the export
pipeline guarantees it).

---

## 4. Types

```ts
type Mat3 = Float32Array; // length 6, 2x3 affine

interface Bone {
  parent: number;          // index into Skeleton.bones; NO_PARENT for roots
  name: string;
  length: number;
  bindLocal: Mat3;         // setup pose, immutable
  local: Mat3;             // current pose, animated
  world: Mat3;             // cached parent.world * local
  inverseBind: Mat3;       // precomputed inverse of bindWorld
  dirty: boolean;          // local was modified since last solveFK
}

interface Skeleton {
  bones: Bone[];           // topo-ordered
  rootIndices: number[];   // i where bones[i].parent === NO_PARENT
}

interface IkConstraint {
  target: number;          // bone whose world translation is the goal
  chain: number[];         // root-first, end-effector-last
  iterations: number;      // FABRIK iteration cap
  poleHint?: number;       // optional bone for 2-bone bend direction
  tolerance?: number;      // FABRIK convergence threshold (world units)
}

const NO_PARENT = -1;
```

---

## 5. Public API

### Construction

```ts
createSkeleton(boneDescs: readonly BoneDesc[]): Skeleton
```

Validates, topo-sorts, allocates matrices, runs an initial FK pass over
`bindLocal`, captures `inverseBind = invert(bindWorld)`, then resets to a
clean state. Throws on duplicate names, unknown parents, cycles, or
self-parented bones.

### Pose evaluation

```ts
solveFK(skeleton: Skeleton, force?: boolean): void
markDirty(skeleton: Skeleton, boneIndex: number): void
setLocalTranslation(skeleton, boneIndex, tx, ty): void
setLocalRotation(skeleton, boneIndex, rotRad): void
setLocalScale(skeleton, boneIndex, sx, sy): void
setLocalTRS(skeleton, boneIndex, tx, ty, rot, sx, sy): void
resetToBindPose(skeleton: Skeleton): void
```

**FK contract.** `solveFK` walks bones in topological order. A bone is
recomputed iff (`force` is true) or (the bone is dirty) or (the bone's
parent was recomputed in this same pass). After the pass every bone is
clean.

**Dirty contract.** `markDirty(i)` marks bone `i` plus every transitive
descendant. The `setLocal*` helpers all call `markDirty` for you.

### Skinning upload

```ts
SKINNING_FLOATS_PER_BONE: 8
getSkinningMatrices(skeleton: Skeleton, out: Float32Array): Float32Array
```

For each bone (in topological order) writes `world * inverseBind` into
`out` at offset `i * 8`:

```
out[i*8 + 0] = S.a    (row 0 col 0)
out[i*8 + 1] = S.b    (row 1 col 0)
out[i*8 + 2] = S.c    (row 0 col 1)
out[i*8 + 3] = S.d    (row 1 col 1)
out[i*8 + 4] = S.tx   (row 0 col 2)
out[i*8 + 5] = S.ty   (row 1 col 2)
out[i*8 + 6] = 0      (padding for rgba32float texel 2)
out[i*8 + 7] = 0      (padding)
```

The 8-float stride packs each bone into **two consecutive RGBA32F texels**
of the renderer's bone texture (§4 / §8). The renderer's
`sampleBoneMatrix(idx)` reads two texels at `(idx*2, 0)` and `(idx*2+1, 0)`
and reassembles the 2x3 affine, discarding the padding floats.

The caller is responsible for ensuring world matrices are current (call
`solveFK` first).

### IK (editor preview only)

```ts
solveTwoBone(sk, parentIdx, childIdx, tx, ty, poleHintX?, poleHintY?): void
solveFabrik(sk, chain, tx, ty, iterations = 10, tolerance = 1e-3): void
bakeIkToFk(sk, constraints, applySamplerAt, times, targetPositionAt, pushKeyframe): void
applyConstraints(sk, constraints: readonly IkConstraint[]): void
```

**Allocation contract.** No allocations occur inside the iteration loop of
either solver. FABRIK uses module-level scratch buffers grown geometrically
across calls.

**Pose hint convention.** Chain bends **toward** the pole.

**Runtime exclusion.** The runtime never imports `ik.ts` or
`constraints.ts`. IK is baked to FK rotation keyframes at export time via
`bakeIkToFk` (PLAN §16 step 1).

### Editor structural ops

```ts
addBone(sk, { name, parentIndex, length?, bindLocal? }): number
removeBone(sk, boneIndex, indexRemap?): number   // returns new bone count
reparentBone(sk, boneIndex, newParentIndex, indexRemap?): void
mirrorBone(sk, rootIndex, axis, renameFn, newParentIndex?): number
hitTest(sk, x, y, threshold): number             // -1 if no hit
```

All ops preserve the topological invariant. `removeBone` and
`reparentBone` accept an optional `Int32Array indexRemap` so callers
holding external bone references can patch them after the structural
change.

### Serialization

```ts
fromDoc(doc: SkeletonDoc): { skeleton, idToIndex: Map<string, number> }
toDoc(skeleton, indexToId: (i: number) => string): SkeletonDoc
fromBin(bin: SkeletonBin): Skeleton
toBin(skeleton, { copy? }): SkeletonBin
docToBin(doc): SkeletonBin
snapshotBone(bone): { ...plain object }
```

Pure functions. The document form uses string UUIDs (owned by Module 11);
the binary form uses indices (consumed by Module 3's FlatBuffers schema).

---

## 6. Performance contract

- FK: **O(N)** per frame, one forward pass, no allocation, no recursion.
- `getSkinningMatrices`: **O(N)**, no allocation, inlined matrix multiply.
- IK: editor-only; FABRIK is O(iterations * chainLength); no per-iteration
  allocation.
- Memory: 4 matrices × 6 floats × 4 bytes = **96 B per bone** plus the
  fixed `Bone` object overhead.

Target: 128 bones × 60Hz on a Snapdragon 7-gen consumes well under 0.1 ms
of CPU per skeleton (FK is just 6 mul + 6 add per bone).

---

## 7. What this package does NOT do

- No animation sampling (Module 9).
- No weight painting or LBS execution (Module 8 — runs in the GPU vertex
  shader).
- No persistence I/O (Module 11 / 16 own file write).
- No rendering or camera state (Module 4).
- No runtime IK — `solveTwoBone` / `solveFabrik` / `applyConstraints` are
  editor-only and tree-shake away from the runtime bundle.

---

## 8. Versioning

This package is `0.0.0` (pre-1.0). Any breaking change to the symbols
above requires a Changesets entry. The matrix layout (§2) and skinning
stride (§5) are the most load-bearing externals — changes there require
coordinated updates to `@s2d/renderer` and `@s2d/skinning`.
