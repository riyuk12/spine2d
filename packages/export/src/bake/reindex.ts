/**
 * Reindex bake stage.
 *
 * PLAN.md §16 step 5: reorder entities by usage frequency so the binary
 * write groups co-accessed entities into contiguous regions, improving
 * runtime cache locality and (for animations) enabling the sampler's
 * sequential cursor to stay in L1.
 *
 * Strategy:
 *   - Bones: keep topological order (parent < child invariant) but tiebreak
 *     by descending "track frequency" (number of animation tracks pointing
 *     at the bone).
 *   - Animations: order by descending state-machine reference count.
 *   - Slots: keep `slotOrder` (caller-controlled draw order) but compact.
 *
 * The transformation returns a new document; references between entities
 * are by ID (per `@s2d/document`'s invariant), so reordering is purely a
 * record-key sort — references don't need patching.
 */

import type {
  AnimationDoc,
  BoneDoc,
  Document,
  SlotDoc,
} from '@s2d/document';

export interface ReindexResult {
  document: Document;
  /** Optional diagnostic mappings for caller inspection. */
  boneIdToIndex: Map<string, number>;
  animationIdToIndex: Map<string, number>;
  slotIdToIndex: Map<string, number>;
}

export function reindexDocument(document: Document): ReindexResult {
  // ── Bone frequency ────────────────────────────────────────────────────
  const boneFreq = new Map<string, number>();
  for (const a of Object.values(document.animations)) {
    for (const t of Object.values(a.tracks)) {
      if (t.target.kind === 'bone') {
        boneFreq.set(t.target.boneId, (boneFreq.get(t.target.boneId) ?? 0) + 1);
      }
    }
  }

  const ordered = topoOrderBones(document.skeleton.bones, document.skeleton.rootBoneIds, boneFreq);
  const boneIdToIndex = new Map<string, number>();
  const newBones: Record<string, BoneDoc> = {};
  ordered.forEach((b, i) => {
    boneIdToIndex.set(b.id, i);
    newBones[b.id] = b;
  });

  // ── Animation frequency by state reference ────────────────────────────
  const animRefs = new Map<string, number>();
  for (const st of Object.values(document.stateMachine.states)) {
    if (st.animationId) animRefs.set(st.animationId, (animRefs.get(st.animationId) ?? 0) + 1);
  }
  const animSorted = Object.values(document.animations).sort((a, b) => {
    const fa = animRefs.get(a.id) ?? 0;
    const fb = animRefs.get(b.id) ?? 0;
    if (fb !== fa) return fb - fa;
    return a.id.localeCompare(b.id);
  });
  const animationIdToIndex = new Map<string, number>();
  const newAnims: Record<string, AnimationDoc> = {};
  animSorted.forEach((a, i) => {
    animationIdToIndex.set(a.id, i);
    newAnims[a.id] = a;
  });

  // ── Slot order ────────────────────────────────────────────────────────
  const slotIdToIndex = new Map<string, number>();
  const newSlots: Record<string, SlotDoc> = {};
  document.slotOrder.forEach((sid, i) => {
    const s = document.slots[sid];
    if (!s) return;
    slotIdToIndex.set(sid, i);
    newSlots[sid] = s;
  });
  // Append unreferenced slots at the end so we don't drop them silently.
  for (const sid of Object.keys(document.slots)) {
    if (!slotIdToIndex.has(sid)) {
      slotIdToIndex.set(sid, slotIdToIndex.size);
      newSlots[sid] = document.slots[sid]!;
    }
  }

  return {
    document: {
      ...document,
      skeleton: { rootBoneIds: document.skeleton.rootBoneIds, bones: newBones },
      animations: newAnims,
      slots: newSlots,
    },
    boneIdToIndex,
    animationIdToIndex,
    slotIdToIndex,
  };
}

/**
 * Walk the bone hierarchy parent-first. Within siblings, sort by
 * descending track frequency to put the hot bones at lower indices.
 */
function topoOrderBones(
  bones: Record<string, BoneDoc>,
  roots: readonly string[],
  freq: Map<string, number>,
): BoneDoc[] {
  const childrenOf = new Map<string | null, BoneDoc[]>();
  for (const b of Object.values(bones)) {
    const arr = childrenOf.get(b.parentId) ?? [];
    arr.push(b);
    childrenOf.set(b.parentId, arr);
  }
  const sortFn = (a: BoneDoc, b: BoneDoc) => {
    const fa = freq.get(a.id) ?? 0;
    const fb = freq.get(b.id) ?? 0;
    if (fb !== fa) return fb - fa;
    return a.id.localeCompare(b.id);
  };
  const visited = new Set<string>();
  const out: BoneDoc[] = [];

  function visit(b: BoneDoc): void {
    if (visited.has(b.id)) return;
    visited.add(b.id);
    out.push(b);
    const kids = (childrenOf.get(b.id) ?? []).slice().sort(sortFn);
    for (const k of kids) visit(k);
  }
  const seedRoots: BoneDoc[] = [];
  for (const rid of roots) {
    const b = bones[rid];
    if (b) seedRoots.push(b);
  }
  // Plus any other parentId === null that wasn't in the explicit root list.
  const orphans = (childrenOf.get(null) ?? []).filter((b) => !roots.includes(b.id));
  seedRoots.push(...orphans);
  seedRoots.sort(sortFn);
  for (const r of seedRoots) visit(r);

  // Any bones unreachable from roots — append at end to avoid data loss.
  for (const b of Object.values(bones)) if (!visited.has(b.id)) out.push(b);
  return out;
}
