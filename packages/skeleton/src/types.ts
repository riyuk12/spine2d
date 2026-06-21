/**
 * Public types for `@s2d/skeleton`.
 *
 * Matrix convention
 * -----------------
 * Every `Mat3` field on a `Bone` is a 6-float `Float32Array` storing a
 * 2x3 affine in column-major basis form:
 *
 *   index: 0  1  2  3  4   5
 *   value: a  b  c  d  tx  ty
 *
 *   | a  c  tx |   | x |
 *   | b  d  ty | * | y |
 *   | 0  0  1  |   | 1 |
 *
 * This is the smallest representation that covers the renderer's needs (LBS
 * of 2D meshes, §8) and matches the `Mat3` brand exported by `@s2d/math`.
 * The trailing row is implicit.
 *
 * Topological ordering
 * --------------------
 * `Skeleton.bones` is stored in topological order: for any bone `i`,
 * `bones[i].parent < i` (or `-1` for a root). This invariant lets FK run as
 * a single forward pass and keeps the dirty propagation strictly local to a
 * contiguous tail slice of the array.
 */

// We deliberately do not import the branded Mat3 from `@s2d/math` here so
// that this package builds standalone. Both packages converge on the same
// underlying `Float32Array` runtime representation.
export type Mat3 = Float32Array;

/** Sentinel parent index for a root bone. */
export const NO_PARENT = -1;

/**
 * A single bone in the hierarchy.
 *
 * `bindLocal`, `local`, `world`, and `inverseBind` are all 2x3 affines
 * (6-float Float32Array). The skeleton owns these buffers — callers must not
 * reallocate them; mutate in place via the `setLocal*` helpers.
 */
export interface Bone {
  /** Index of parent bone in `Skeleton.bones`, or `NO_PARENT` for a root. */
  parent: number;
  name: string;
  /** Bone length along its local +X axis (visualisation + IK reach). */
  length: number;
  /** Setup-pose local transform (rest pose). Never mutated after load. */
  bindLocal: Mat3;
  /** Current local transform. Animation pose = bindLocal composed with delta. */
  local: Mat3;
  /** Cached world transform (parent.world * local). Written by `solveFK`. */
  world: Mat3;
  /**
   * Precomputed `inverse(bindWorld)`. Multiplied with `world` in
   * `getSkinningMatrices` to produce the LBS matrix uploaded to the GPU.
   */
  inverseBind: Mat3;
  /**
   * True when `world` is stale w.r.t. `local` (or w.r.t. any ancestor's
   * `local`). FK recomputes only dirty bones; setters mark the bone and all
   * descendants dirty.
   */
  dirty: boolean;
}

/**
 * A skeleton — a flat array of bones in topological order, plus a cached
 * list of root indices for traversal helpers.
 *
 * Bones are addressed by integer index throughout the runtime. The document
 * layer (Module 11) is responsible for the string-ID <-> index mapping; see
 * `serialize.ts`.
 */
export interface Skeleton {
  bones: Bone[];
  /** Indices of bones whose parent is `NO_PARENT`. */
  rootIndices: number[];
}

/**
 * Authoring-time description of a bone, used by `createSkeleton`.
 *
 * Parents may be referenced by name or by index. Names are convenient for
 * hand-authored fixtures and the document layer; indices are convenient for
 * binary serialization. If both are supplied, `parentIndex` wins.
 */
export interface BoneDesc {
  name: string;
  /** Parent bone name (`null` / undefined for root). */
  parent?: string | null;
  /** Parent bone index in the *input* list, takes precedence over `parent`. */
  parentIndex?: number;
  length?: number;
  /**
   * Optional bind-pose local transform. If omitted, identity is used.
   * Caller retains ownership; `createSkeleton` copies the values.
   */
  bindLocal?: ArrayLike<number>;
}

/**
 * Editor-side IK constraint.
 *
 * `chain` is the bone indices from the root of the chain down to the
 * end-effector. `target` is the bone whose world translation the chain
 * should reach. `iterations` caps FABRIK passes; 2-bone constraints ignore
 * it (analytic solve).
 *
 * Constraints are *editor-only*: at export time `bakeIkToFk` rewrites them
 * as FK keyframes (PLAN §7 "No runtime IK"). The runtime path never sees
 * them.
 */
export interface IkConstraint {
  /** Bone index used as the world-space target position. */
  target: number;
  /** Chain bone indices, root-of-chain first, end-effector last. */
  chain: number[];
  iterations: number;
  /**
   * Optional pole-hint bone index — biases the bend direction of a 2-bone
   * analytic solve. Ignored for FABRIK.
   */
  poleHint?: number;
  /**
   * Convergence tolerance in world units. FABRIK exits early when the
   * end-effector is within this distance of the target.
   */
  tolerance?: number;
}
