/**
 * Real Inspector — binds @s2d/editor-ui widgets to the selected document
 * entity and dispatches commands on edit.
 *
 * Supports: collection, bone, slot, mesh. When no primary selection but
 * an active collection exists, the Collection editor is shown.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  EmptyHint,
  NumberDrag,
  Panel,
  Vec2Input,
  ColorPicker,
  useUIStore,
  type RGBA,
  type Vec2,
} from '@s2d/editor-ui';
import {
  addAnimation,
  addIkConstraint,
  newId,
  removeIkConstraint,
  renameCollection,
  setActiveAnimationForCollection,
  setBoneTransform,
  setCollectionLocked,
  setCollectionOrigin,
  setCollectionVisible,
  setIkConstraint,
  setSlotAttachment,
  setSlotBone,
  type AnimationDoc,
  type BoneDoc,
  type CollectionDoc,
  type Id,
  type IkConstraintDoc,
  type MeshDoc,
  type SlotDoc,
} from '@s2d/document';
import { useAdapter, useDocument } from './adapters/DocumentContext';
import { useActiveCollectionId } from './adapters/activeCollection';
import { invalidateRestPose } from './render/sceneBuilder';

function FieldRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '88px 1fr',
        alignItems: 'center',
        gap: 8,
        marginBottom: 6,
      }}
    >
      <span style={{ color: 'var(--s2d-text-3)', fontSize: 'var(--s2d-fs-sm)' }}>{label}</span>
      <div style={{ minWidth: 0 }}>{children}</div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section
      style={{
        marginBottom: 12,
        borderBottom: '1px solid var(--s2d-border-1)',
        paddingBottom: 8,
      }}
    >
      <h3
        style={{
          margin: '0 0 6px',
          fontSize: 'var(--s2d-fs-sm)',
          color: 'var(--s2d-text-3)',
          fontWeight: 'var(--s2d-fw-medium)',
          textTransform: 'uppercase',
          letterSpacing: 0.4,
        }}
      >
        {title}
      </h3>
      {children}
    </section>
  );
}

function useSelectionId(): { kind: string | null; id: Id | null } {
  const { selection } = useAdapter();
  const [snap, setSnap] = useState(() => selection.getState());
  useEffect(() => {
    const unsub = selection.subscribe(() => setSnap(selection.getState()));
    return unsub;
  }, [selection]);
  const primary = snap.primary;
  if (!primary) return { kind: null, id: null };
  return { kind: primary.kind, id: primary.id };
}

// ---------------------------------------------------------------------------
// Collection editor
// ---------------------------------------------------------------------------

function CollectionEditor({ collection }: { collection: CollectionDoc }) {
  const { store } = useAdapter();
  const doc = useDocument();
  const [nameDraft, setNameDraft] = useState(collection.name);

  // Keep local draft in sync if the underlying name changes externally.
  useEffect(() => {
    setNameDraft(collection.name);
  }, [collection.name]);

  const animations = useMemo<AnimationDoc[]>(
    () =>
      Object.values(doc.animations).filter(
        (a) => a.collectionId === collection.id,
      ),
    [doc.animations, collection.id],
  );

  const commitName = () => {
    const next = nameDraft.trim();
    if (next.length > 0 && next !== collection.name) {
      store.dispatch(renameCollection({ id: collection.id, name: next }));
    } else {
      setNameDraft(collection.name);
    }
  };

  const origin: Vec2 = { x: collection.origin.x, y: collection.origin.y };

  const setOrigin = (v: Vec2) => {
    store.dispatch(setCollectionOrigin({ id: collection.id, x: v.x, y: v.y }));
  };

  const onSelectAnim = (id: Id | '') => {
    store.dispatch(
      setActiveAnimationForCollection({
        id: collection.id,
        animationId: id === '' ? null : id,
      }),
    );
  };

  const onCreateAnim = () => {
    // Pick a unique-ish default name within the collection.
    let n = 1;
    const existing = new Set(animations.map((a) => a.name));
    while (existing.has(`Animation ${n}`)) n++;
    // Pre-generate the id so we can mark it active in the same tick.
    // (Editor spec wants `duration: 2000` ms — addAnimation stores it
    // verbatim, so callers downstream must interpret consistently.)
    const animId = newId();
    store.dispatch(
      addAnimation({
        id: animId,
        name: `Animation ${n}`,
        duration: 2,
        collectionId: collection.id,
      }),
    );
    store.dispatch(
      setActiveAnimationForCollection({
        id: collection.id,
        animationId: animId,
      }),
    );
  };

  return (
    <>
      <Section title="Collection">
        <FieldRow label="Name">
          <input
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              else if (e.key === 'Escape') {
                setNameDraft(collection.name);
                (e.target as HTMLInputElement).blur();
              }
            }}
            style={inputStyle}
          />
        </FieldRow>
        <FieldRow label="Origin">
          <Vec2Input value={origin} onChange={setOrigin} />
        </FieldRow>
        <FieldRow label="Visible">
          <input
            type="checkbox"
            checked={collection.visible}
            onChange={(e) =>
              store.dispatch(
                setCollectionVisible({ id: collection.id, visible: e.target.checked }),
              )
            }
          />
        </FieldRow>
        <FieldRow label="Locked">
          <input
            type="checkbox"
            checked={collection.locked}
            onChange={(e) =>
              store.dispatch(
                setCollectionLocked({ id: collection.id, locked: e.target.checked }),
              )
            }
          />
        </FieldRow>
        <FieldRow label="Rest Pose">
          <button
            type="button"
            onClick={() => invalidateRestPose(collection.id)}
            style={{ ...inputStyle, padding: '2px 8px', cursor: 'pointer' }}
            title="Re-capture the rest pose from the current bone transforms"
          >
            Capture
          </button>
        </FieldRow>
      </Section>
      <Section title="Animation">
        <FieldRow label="Active">
          <div style={{ display: 'flex', gap: 6 }}>
            <select
              value={collection.activeAnimationId ?? ''}
              onChange={(e) => onSelectAnim(e.target.value as Id | '')}
              style={{ ...inputStyle, padding: '4px 6px', flex: 1 }}
            >
              <option value="">— none —</option>
              {animations.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onCreateAnim}
              style={{
                background: 'var(--s2d-bg-2)',
                border: '1px solid var(--s2d-border-1)',
                color: 'var(--s2d-text-1)',
                padding: '4px 8px',
                fontSize: 'var(--s2d-fs-sm)',
                borderRadius: 3,
                cursor: 'pointer',
              }}
            >
              + New
            </button>
          </div>
        </FieldRow>
      </Section>
      <IkConstraintsSection collection={collection} />
    </>
  );
}

// ---------------------------------------------------------------------------
// IK Constraints section — lists, adds, removes, and edits constraints
// whose chain + target bones live in the active collection. Constraints
// crossing collection boundaries are hidden here (`solveCollectionPose`
// also skips them at runtime).
// ---------------------------------------------------------------------------

function IkConstraintsSection({ collection }: { collection: CollectionDoc }) {
  const { store } = useAdapter();
  const doc = useDocument();

  const collectionBones = useMemo<BoneDoc[]>(
    () => Object.values(doc.skeleton.bones).filter((b) => b.collectionId === collection.id),
    [doc.skeleton.bones, collection.id],
  );

  const constraints = useMemo<IkConstraintDoc[]>(() => {
    const map = doc.skeleton.ikConstraints;
    const order = doc.skeleton.ikConstraintOrder;
    if (!map || !order) return [];
    const owned = new Set(collectionBones.map((b) => b.id));
    const out: IkConstraintDoc[] = [];
    for (const id of order) {
      const c = map[id];
      if (!c) continue;
      // Only surface constraints fully contained in this collection.
      if (!owned.has(c.targetBoneId)) continue;
      let ok = true;
      for (const bid of c.chain) {
        if (!owned.has(bid)) {
          ok = false;
          break;
        }
      }
      if (ok) out.push(c);
    }
    return out;
  }, [doc.skeleton.ikConstraints, doc.skeleton.ikConstraintOrder, collectionBones]);

  const onAdd = () => {
    if (collectionBones.length < 2) return;
    const parent = collectionBones[0]!;
    const child = collectionBones[1] ?? collectionBones[0]!;
    let n = 1;
    const existing = new Set(constraints.map((c) => c.name));
    while (existing.has(`IK ${n}`)) n++;
    store.dispatch(
      addIkConstraint({
        id: newId(),
        name: `IK ${n}`,
        chain: [parent.id, child.id],
        targetBoneId: child.id,
        mix: 1,
        iterations: 10,
      }),
    );
  };

  return (
    <Section title="IK Constraints">
      {constraints.length === 0 ? (
        <div
          style={{
            color: 'var(--s2d-text-3)',
            fontSize: 'var(--s2d-fs-sm)',
            marginBottom: 6,
          }}
        >
          No constraints in this collection.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 6 }}>
          {constraints.map((c) => (
            <ConstraintRow key={c.id} constraint={c} bones={collectionBones} />
          ))}
        </div>
      )}
      <button
        type="button"
        onClick={onAdd}
        disabled={collectionBones.length < 2}
        title={
          collectionBones.length < 2
            ? 'Need at least two bones in the collection to create an IK chain'
            : 'Add a 2-bone IK constraint'
        }
        style={{
          background: 'var(--s2d-bg-2)',
          border: '1px solid var(--s2d-border-1)',
          color: collectionBones.length < 2 ? 'var(--s2d-text-3)' : 'var(--s2d-text-1)',
          padding: '4px 8px',
          fontSize: 'var(--s2d-fs-sm)',
          borderRadius: 3,
          cursor: collectionBones.length < 2 ? 'not-allowed' : 'pointer',
          opacity: collectionBones.length < 2 ? 0.55 : 1,
        }}
      >
        + Add IK Constraint
      </button>
    </Section>
  );
}

function ConstraintRow({
  constraint,
  bones,
}: {
  constraint: IkConstraintDoc;
  bones: readonly BoneDoc[];
}) {
  const { store } = useAdapter();
  const [nameDraft, setNameDraft] = useState(constraint.name);
  useEffect(() => setNameDraft(constraint.name), [constraint.name]);

  const patch = (
    p: Parameters<typeof setIkConstraint>[0]['patch'],
  ): void => {
    store.dispatch(setIkConstraint({ id: constraint.id, patch: p }));
  };

  const commitName = (): void => {
    const next = nameDraft.trim();
    if (next.length > 0 && next !== constraint.name) {
      patch({ name: next });
    } else {
      setNameDraft(constraint.name);
    }
  };

  const setChainAt = (index: number, boneId: Id): void => {
    const nextChain = [...constraint.chain];
    nextChain[index] = boneId;
    patch({ chain: nextChain });
  };

  const addChainBone = (): void => {
    // Default new chain bone to the current tip's first child (if any) so
    // typical "shoulder → elbow → wrist" chains assemble in a couple of
    // clicks; otherwise just append the first available bone.
    const tip = constraint.chain[constraint.chain.length - 1];
    const child = bones.find((b) => b.parentId === tip);
    const append = child?.id ?? bones[0]?.id;
    if (append === undefined) return;
    patch({ chain: [...constraint.chain, append] });
  };

  const removeChainBone = (index: number): void => {
    if (constraint.chain.length <= 2) return; // keep a minimum chain length
    const nextChain = constraint.chain.filter((_, i) => i !== index);
    patch({ chain: nextChain });
  };

  return (
    <div
      style={{
        border: '1px solid var(--s2d-border-1)',
        borderRadius: 3,
        padding: 6,
        background: 'var(--s2d-bg-2)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <input
          type="text"
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            else if (e.key === 'Escape') {
              setNameDraft(constraint.name);
              (e.target as HTMLInputElement).blur();
            }
          }}
          style={{ ...inputStyle, flex: 1, fontWeight: 'var(--s2d-fw-medium)' }}
        />
        <button
          type="button"
          onClick={() => store.dispatch(removeIkConstraint({ id: constraint.id }))}
          title="Delete constraint"
          style={{
            background: 'transparent',
            border: '1px solid var(--s2d-border-1)',
            color: 'var(--s2d-text-2)',
            padding: '2px 8px',
            fontSize: 'var(--s2d-fs-sm)',
            borderRadius: 3,
            cursor: 'pointer',
          }}
        >
          ×
        </button>
      </div>
      <FieldRow label="Chain">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {constraint.chain.map((boneId, i) => (
            <div key={`${i}-${boneId}`} style={{ display: 'flex', gap: 4 }}>
              <select
                value={boneId}
                onChange={(e) => setChainAt(i, e.target.value as Id)}
                style={{ ...inputStyle, padding: '4px 6px', flex: 1 }}
              >
                {bones.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              {constraint.chain.length > 2 && (
                <button
                  type="button"
                  onClick={() => removeChainBone(i)}
                  title="Remove from chain"
                  style={{
                    background: 'transparent',
                    border: '1px solid var(--s2d-border-1)',
                    color: 'var(--s2d-text-2)',
                    padding: '0 6px',
                    fontSize: 'var(--s2d-fs-sm)',
                    borderRadius: 3,
                    cursor: 'pointer',
                  }}
                >
                  −
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            onClick={addChainBone}
            style={{
              background: 'transparent',
              border: '1px dashed var(--s2d-border-1)',
              color: 'var(--s2d-text-3)',
              padding: '2px 6px',
              fontSize: 'var(--s2d-fs-sm)',
              borderRadius: 3,
              cursor: 'pointer',
              alignSelf: 'flex-start',
            }}
          >
            + Add bone (FABRIK)
          </button>
        </div>
      </FieldRow>
      <FieldRow label="Target">
        <select
          value={constraint.targetBoneId}
          onChange={(e) => patch({ targetBoneId: e.target.value as Id })}
          style={{ ...inputStyle, padding: '4px 6px' }}
        >
          {bones.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </FieldRow>
      {constraint.chain.length === 2 && (
        <FieldRow label="Pole">
          <select
            value={constraint.poleBoneId ?? ''}
            onChange={(e) =>
              patch({
                poleBoneId: e.target.value === '' ? null : (e.target.value as Id),
              })
            }
            style={{ ...inputStyle, padding: '4px 6px' }}
          >
            <option value="">— none —</option>
            {bones.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </FieldRow>
      )}
      <FieldRow label="Mix">
        <NumberDrag
          value={constraint.mix}
          onChange={(v) => patch({ mix: Math.max(0, Math.min(1, v)) })}
          step={0.01}
          min={0}
          max={1}
        />
      </FieldRow>
      {constraint.chain.length >= 3 && (
        <FieldRow label="Iterations">
          <NumberDrag
            value={constraint.iterations}
            onChange={(v) => patch({ iterations: Math.max(1, Math.round(v)) })}
            step={1}
            min={1}
            max={50}
          />
        </FieldRow>
      )}
    </div>
  );
}

function CollectionSummaryCard({ collection, hint }: { collection: CollectionDoc; hint: string }) {
  return (
    <Section title="Collection">
      <div style={{ fontSize: 'var(--s2d-fs-md)', color: 'var(--s2d-text-1)', marginBottom: 4 }}>
        {collection.name}
      </div>
      <div style={{ fontSize: 'var(--s2d-fs-sm)', color: 'var(--s2d-text-3)' }}>{hint}</div>
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Leaf editors (unchanged behaviour from before)
// ---------------------------------------------------------------------------

function BoneEditor({ bone }: { bone: BoneDoc }) {
  const { store } = useAdapter();
  const pos: Vec2 = { x: bone.bind.position[0], y: bone.bind.position[1] };
  const update = (patch: Partial<BoneDoc['bind']>) =>
    store.dispatch(setBoneTransform({ id: bone.id, bind: patch }));

  return (
    <>
      <Section title="Identity">
        <FieldRow label="Name">
          <input
            type="text"
            value={bone.name}
            readOnly
            style={inputStyle}
          />
        </FieldRow>
      </Section>
      <Section title="Transform">
        <FieldRow label="Position">
          <Vec2Input value={pos} onChange={(v) => update({ position: [v.x, v.y] })} />
        </FieldRow>
        <FieldRow label="Rotation">
          <NumberDrag
            value={(bone.bind.rotation * 180) / Math.PI}
            onChange={(deg) => update({ rotation: (deg * Math.PI) / 180 })}
            step={1}
            suffix="°"
          />
        </FieldRow>
        <FieldRow label="Scale X">
          <NumberDrag
            value={bone.bind.scale[0]}
            onChange={(sx) => update({ scale: [sx, bone.bind.scale[1]] })}
            step={0.01}
          />
        </FieldRow>
        <FieldRow label="Scale Y">
          <NumberDrag
            value={bone.bind.scale[1]}
            onChange={(sy) => update({ scale: [bone.bind.scale[0], sy] })}
            step={0.01}
          />
        </FieldRow>
        <FieldRow label="Length">
          <NumberDrag value={bone.length} onChange={() => {}} step={1} min={0} />
        </FieldRow>
      </Section>
    </>
  );
}

function SlotEditor({ slot }: { slot: SlotDoc }) {
  const { store } = useAdapter();
  const doc = useDocument();
  // SlotDoc.color is [r,g,b,a] in 0..1; ColorPicker's RGBA uses
  // r,g,b in 0..255 and a in 0..1.
  const color: RGBA = {
    r: Math.round((slot.color[0] ?? 1) * 255),
    g: Math.round((slot.color[1] ?? 1) * 255),
    b: Math.round((slot.color[2] ?? 1) * 255),
    a: slot.color[3] ?? 1,
  };

  return (
    <>
      <Section title="Identity">
        <FieldRow label="Name">
          <input type="text" value={slot.name} readOnly style={inputStyle} />
        </FieldRow>
        <FieldRow label="Bone">
          <select
            value={slot.boneId}
            onChange={(e) =>
              store.dispatch(setSlotBone({ id: slot.id, boneId: e.target.value }))
            }
            style={{ ...inputStyle, padding: '4px 6px' }}
          >
            {Object.values(doc.skeleton.bones)
              .filter((b) => b.collectionId === slot.collectionId)
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
          </select>
        </FieldRow>
      </Section>
      <Section title="Display">
        <FieldRow label="Attachment">
          <select
            value={slot.attachmentId ?? ''}
            onChange={(e) =>
              store.dispatch(
                setSlotAttachment({
                  id: slot.id,
                  attachmentId: e.target.value || null,
                }),
              )
            }
            style={{ ...inputStyle, padding: '4px 6px' }}
          >
            <option value="">— none —</option>
            {slot.attachmentIds.map((aid) => {
              const mesh = doc.meshes[aid];
              return (
                <option key={aid} value={aid}>
                  {mesh?.name ?? aid}
                </option>
              );
            })}
          </select>
        </FieldRow>
        <FieldRow label="Color">
          <ColorPicker value={color} onChange={() => {}} />
        </FieldRow>
        <FieldRow label="Blend">
          <span style={{ color: 'var(--s2d-text-2)', fontSize: 'var(--s2d-fs-sm)' }}>
            {slot.blendMode}
          </span>
        </FieldRow>
      </Section>
    </>
  );
}

function MeshEditor({ mesh }: { mesh: MeshDoc }) {
  const doc = useDocument();
  const asset = mesh.assetId ? doc.assets[mesh.assetId] : null;
  return (
    <>
      <Section title="Identity">
        <FieldRow label="Name">
          <input type="text" value={mesh.name} readOnly style={inputStyle} />
        </FieldRow>
        <FieldRow label="Asset">
          <span style={{ color: 'var(--s2d-text-2)', fontSize: 'var(--s2d-fs-sm)' }}>
            {asset?.name ?? '—'}
          </span>
        </FieldRow>
      </Section>
      <Section title="Geometry">
        <FieldRow label="Vertices">
          <span style={readOnlyStyle}>{mesh.vertices.length / 2}</span>
        </FieldRow>
        <FieldRow label="Triangles">
          <span style={readOnlyStyle}>{mesh.indices.length / 3}</span>
        </FieldRow>
        <FieldRow label="Weights">
          <span style={readOnlyStyle}>{mesh.weights.length}</span>
        </FieldRow>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------------
// Host
// ---------------------------------------------------------------------------

export function InspectorHost(): JSX.Element {
  const doc = useDocument();
  const sel = useSelectionId();
  const activeCid = useActiveCollectionId();
  const uiSelectionId = useUIStore((s) => s.selection.id);

  const activeCollection = activeCid ? doc.collections[activeCid] ?? null : null;

  let content: ReactNode;
  if (sel.kind === 'bone' && sel.id) {
    const bone = doc.skeleton.bones[sel.id];
    content = bone ? <BoneEditor bone={bone} /> : <EmptyHint>Bone not found.</EmptyHint>;
  } else if (sel.kind === 'slot' && sel.id) {
    const slot = doc.slots[sel.id];
    content = slot ? <SlotEditor slot={slot} /> : <EmptyHint>Slot not found.</EmptyHint>;
  } else if (sel.kind === 'mesh' && sel.id) {
    const mesh = doc.meshes[sel.id];
    content = mesh ? <MeshEditor mesh={mesh} /> : <EmptyHint>Mesh not found.</EmptyHint>;
  } else if (activeCollection) {
    // No leaf primary; check if a synthetic group node was the last
    // thing clicked — in that case show a summary card instead of the
    // full editor (so the user knows their click landed on a folder).
    const uid = uiSelectionId ?? '';
    if (uid.startsWith('__mesh-group-')) {
      content = (
        <CollectionSummaryCard
          collection={activeCollection}
          hint="Mesh group — select a slot inside to edit it."
        />
      );
    } else if (uid.startsWith('__skel-group-')) {
      content = (
        <CollectionSummaryCard
          collection={activeCollection}
          hint="Skeleton group — select a bone inside to edit it."
        />
      );
    } else {
      content = <CollectionEditor collection={activeCollection} />;
    }
  } else {
    content = <EmptyHint>Select an entity in the viewport or hierarchy.</EmptyHint>;
  }

  return (
    <Panel title="Inspector">
      <div style={{ padding: 8 }}>{content}</div>
    </Panel>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  background: 'var(--s2d-bg-2)',
  border: '1px solid var(--s2d-border-1)',
  color: 'var(--s2d-text-1)',
  padding: '4px 6px',
  fontSize: 'var(--s2d-fs-sm)',
  borderRadius: 3,
};

const readOnlyStyle: React.CSSProperties = {
  color: 'var(--s2d-text-2)',
  fontSize: 'var(--s2d-fs-sm)',
  fontFamily: 'var(--s2d-font-mono)',
};
