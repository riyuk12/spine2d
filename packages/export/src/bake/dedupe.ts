/**
 * Dedupe bake stage.
 *
 * PLAN.md §16 step 3: drop redundant scene entities.
 *   - Identical meshes (same vertices + uvs + indices + weights) collapse
 *     to a single instance; all slot attachments that referenced the
 *     duplicate are redirected.
 *   - Identical animations (same set of tracks/keyframes by hash) collapse
 *     to one; state machine states referencing duplicates are redirected.
 *   - Bones with no animation track and no mesh weight referencing them
 *     are dropped.
 *   - Slots whose attachment list is empty (and have no animation tracks)
 *     are dropped.
 *
 * Pure `Document → Document`. Stable, deterministic — the same input
 * always produces the same output.
 */

import type {
  AnimationDoc,
  Document,
  KeyframeDoc,
  MeshDoc,
  SlotDoc,
  TrackDoc,
} from '@s2d/document';

export interface DedupeStats {
  meshesDropped: number;
  bonesDropped: number;
  slotsDropped: number;
  animationsDropped: number;
}

export interface DedupeResult {
  document: Document;
  stats: DedupeStats;
}

export function dedupeDocument(document: Document): DedupeResult {
  const meshDedup = dedupeMeshes(document);
  const animDedup = dedupeAnimations(meshDedup.document);
  const unusedBones = dropUnusedBones(animDedup.document);
  const unusedSlots = dropUnusedSlots(unusedBones.document);

  return {
    document: unusedSlots.document,
    stats: {
      meshesDropped: meshDedup.dropped,
      bonesDropped: unusedBones.dropped,
      slotsDropped: unusedSlots.dropped,
      animationsDropped: animDedup.dropped,
    },
  };
}

// ---------------------------------------------------------------------------
// Mesh dedup
// ---------------------------------------------------------------------------

interface MeshDedupeOut {
  document: Document;
  dropped: number;
}

function dedupeMeshes(doc: Document): MeshDedupeOut {
  const meshes = doc.meshes;
  const byHash = new Map<string, string>(); // hash → canonical mesh id
  const remap = new Map<string, string>(); // dup id → canonical id

  for (const id of Object.keys(meshes)) {
    const m = meshes[id]!;
    const h = hashMesh(m);
    const existing = byHash.get(h);
    if (existing) {
      remap.set(id, existing);
    } else {
      byHash.set(h, id);
    }
  }

  if (remap.size === 0) {
    return { document: doc, dropped: 0 };
  }

  const newMeshes: Record<string, MeshDoc> = {};
  for (const id of Object.keys(meshes)) {
    if (!remap.has(id)) newMeshes[id] = meshes[id]!;
  }

  // Patch slots that reference removed meshes.
  const newSlots: Record<string, SlotDoc> = {};
  for (const sid of Object.keys(doc.slots)) {
    const s = doc.slots[sid]!;
    const canonical = (s.attachmentId && remap.get(s.attachmentId)) ?? s.attachmentId;
    const newAttachments = s.attachmentIds.map((aid) => remap.get(aid) ?? aid);
    newSlots[sid] = { ...s, attachmentId: canonical, attachmentIds: dedupArray(newAttachments) };
  }

  return {
    document: { ...doc, meshes: newMeshes, slots: newSlots },
    dropped: remap.size,
  };
}

function hashMesh(m: MeshDoc): string {
  // Lightweight deterministic hash: not crypto, just collision-resistant
  // enough for the editor scope. We fold each field into a sum / xor.
  const parts: string[] = [];
  parts.push(`v:${roundJoin(m.vertices)}`);
  parts.push(`u:${roundJoin(m.uvs)}`);
  parts.push(`i:${m.indices.join(',')}`);
  for (const w of m.weights) {
    parts.push(`w:${w.boneIds.join('|')}:${w.weights.map((x) => Math.round(x * 1e4) / 1e4).join('|')}`);
  }
  return parts.join(';');
}

function roundJoin(a: readonly number[]): string {
  let s = '';
  for (let i = 0; i < a.length; i++) {
    s += (Math.round((a[i] ?? 0) * 1e4) / 1e4).toString();
    if (i < a.length - 1) s += ',';
  }
  return s;
}

function dedupArray<T>(a: readonly T[]): T[] {
  const seen = new Set<T>();
  const out: T[] = [];
  for (const x of a) {
    if (!seen.has(x)) {
      seen.add(x);
      out.push(x);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Animation dedup
// ---------------------------------------------------------------------------

function dedupeAnimations(doc: Document): { document: Document; dropped: number } {
  const anims = doc.animations;
  const byHash = new Map<string, string>();
  const remap = new Map<string, string>();
  for (const id of Object.keys(anims)) {
    const h = hashAnim(anims[id]!);
    const existing = byHash.get(h);
    if (existing) remap.set(id, existing);
    else byHash.set(h, id);
  }
  if (remap.size === 0) return { document: doc, dropped: 0 };

  const newAnims: Record<string, AnimationDoc> = {};
  for (const id of Object.keys(anims)) {
    if (!remap.has(id)) newAnims[id] = anims[id]!;
  }

  // Patch state-machine states.
  const sm = doc.stateMachine;
  const newStates = { ...sm.states };
  for (const sid of Object.keys(newStates)) {
    const st = newStates[sid]!;
    if (st.animationId && remap.has(st.animationId)) {
      newStates[sid] = { ...st, animationId: remap.get(st.animationId) ?? st.animationId };
    }
  }

  return {
    document: { ...doc, animations: newAnims, stateMachine: { ...sm, states: newStates } },
    dropped: remap.size,
  };
}

function hashAnim(a: AnimationDoc): string {
  const parts: string[] = [];
  parts.push(`d:${a.duration}`);
  const trackIds = Object.keys(a.tracks).sort();
  for (const tid of trackIds) {
    const t = a.tracks[tid]!;
    parts.push(`t:${hashTrackTarget(t.target)}`);
    for (const kid of t.keyframeIds) {
      const k = a.keyframes[kid];
      if (!k) continue;
      parts.push(`k:${hashKey(k)}`);
    }
  }
  return parts.join('|');
}

function hashTrackTarget(t: TrackDoc['target']): string {
  switch (t.kind) {
    case 'bone':
      return `bone:${t.boneId}:${t.property}`;
    case 'slot-color':
      return `sc:${t.slotId}`;
    case 'slot-attachment':
      return `sa:${t.slotId}`;
    case 'draw-order':
      return 'do';
    case 'deform':
      return `df:${t.meshId}:${t.vertexIndex}:${t.axis}`;
    case 'event':
      return `ev:${t.name}`;
  }
}

function hashKey(k: KeyframeDoc): string {
  return `${k.time}:${valueHash(k.value)}:${k.interpolation}`;
}

function valueHash(v: KeyframeDoc['value']): string {
  if (typeof v === 'number') return `n${v}`;
  if (typeof v === 'string') return `s${v}`;
  if (typeof v === 'boolean') return `b${v ? 1 : 0}`;
  if (Array.isArray(v)) return `a[${v.join(',')}]`;
  return '';
}

// ---------------------------------------------------------------------------
// Unused bones
// ---------------------------------------------------------------------------

function dropUnusedBones(doc: Document): { document: Document; dropped: number } {
  const used = new Set<string>();
  // Bones referenced by mesh weights.
  for (const m of Object.values(doc.meshes)) {
    for (const w of m.weights) for (const bid of w.boneIds) used.add(bid);
  }
  // Bones referenced by animation tracks.
  for (const a of Object.values(doc.animations)) {
    for (const t of Object.values(a.tracks)) {
      if (t.target.kind === 'bone') used.add(t.target.boneId);
    }
  }
  // Bones referenced by slots (slots are attached to a bone).
  for (const s of Object.values(doc.slots)) used.add(s.boneId);
  // Always preserve parents of used bones so the chain stays connected.
  let changed = true;
  while (changed) {
    changed = false;
    for (const b of Object.values(doc.skeleton.bones)) {
      if (used.has(b.id) && b.parentId && !used.has(b.parentId)) {
        used.add(b.parentId);
        changed = true;
      }
    }
  }

  const allBones = Object.keys(doc.skeleton.bones);
  const dropList = allBones.filter((id) => !used.has(id));
  if (dropList.length === 0) return { document: doc, dropped: 0 };

  const newBones: typeof doc.skeleton.bones = {};
  for (const id of allBones) if (used.has(id)) newBones[id] = doc.skeleton.bones[id]!;
  const newRoots = doc.skeleton.rootBoneIds.filter((id) => used.has(id));

  return {
    document: {
      ...doc,
      skeleton: { bones: newBones, rootBoneIds: newRoots },
    },
    dropped: dropList.length,
  };
}

// ---------------------------------------------------------------------------
// Unused slots
// ---------------------------------------------------------------------------

function dropUnusedSlots(doc: Document): { document: Document; dropped: number } {
  const referenced = new Set<string>();
  for (const a of Object.values(doc.animations)) {
    for (const t of Object.values(a.tracks)) {
      if (t.target.kind === 'slot-color' || t.target.kind === 'slot-attachment') {
        referenced.add(t.target.slotId);
      }
    }
  }
  const allSlotIds = Object.keys(doc.slots);
  const dropList = allSlotIds.filter((id) => {
    const s = doc.slots[id]!;
    // Keep slots with at least one attachment, or referenced by animation,
    // or in the explicit slotOrder.
    if (referenced.has(id)) return false;
    if (s.attachmentId !== null) return false;
    if (s.attachmentIds.length > 0) return false;
    return true;
  });
  if (dropList.length === 0) return { document: doc, dropped: 0 };
  const newSlots: Record<string, SlotDoc> = {};
  for (const id of allSlotIds) if (!dropList.includes(id)) newSlots[id] = doc.slots[id]!;
  const newOrder = doc.slotOrder.filter((id) => !dropList.includes(id));
  return {
    document: { ...doc, slots: newSlots, slotOrder: newOrder },
    dropped: dropList.length,
  };
}
