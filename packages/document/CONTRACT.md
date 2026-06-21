# `@s2d/document` — Module Contract

> Owner agent: **doc-agent** · Plan reference: [`PLAN.md` §11](../../PLAN.md)

This module is the **single source of truth** for the editor's authoring
state. It owns the document tree, the command pattern that mutates it,
the undo/redo stack, schema migrations, and the on-disk / in-browser
persistence layers.

It is a *foundation* module — no other `@s2d/*` package is imported.

---

## 1. Public surface

### Top-level (`@s2d/document`)

| Export | Purpose |
|---|---|
| `createDocument(opts?)` | Build a brand-new empty `Document`. |
| `DocumentStore` | Mutable container around a `Document` + undo stack + pub-sub. |
| `UndoStack` | Bounded LIFO with time-window coalescing. |
| `SelectionStore` | Ephemeral selection state — **outside** the undoable document. |
| `defineCommand` | Factory used to build undoable mutations from an Immer producer. |
| `applyPatches(doc, patches)` | Apply Immer JSON-patches to a `Document`. |
| `documentToJSON` / `documentFromJSON` | Lossless serialization (handles BigInt, TypedArrays, ArrayBuffer). |
| `registerMigration(from, to, fn)` / `migrate(doc, target?)` | Schema migration framework. |
| `newId()` / `isId()` | Stable string IDs (nanoid-backed). |
| `DOCUMENT_SCHEMA_VERSION` | Current schema version constant. |
| Built-in commands | `addBone`, `removeBone`, `setBoneTransform`, `reparentBone`, `addMesh`, `setMeshVertices`, `setMeshWeights`, `addSlot`, `removeSlot`, `setSlotAttachment`, `setSlotDrawOrder`, `addKeyframe`, `removeKeyframe`, `setKeyframeValue`, `setKeyframeTangent`, `addAnimation`, `renameAnimation`, `setAnimationDuration`, `addCollection`, `removeCollection`, `renameCollection`, `setCollectionOrigin`, `setCollectionVisible`, `setCollectionLocked`, `setActiveAnimationForCollection`, `reorderCollections`, `addBoneToCollection`, `removeBoneFromCollection`, `addState`, `addTransition`, `setInput`. |

### Subpaths (intentionally opt-in — pull in browser globals)

| Subpath | Purpose |
|---|---|
| `@s2d/document/persistence/indexeddb` | `IndexedDBPersistence` — Dexie-backed autosave + rolling snapshots. |
| `@s2d/document/persistence/file-system` | `saveToFile`, `openFromFile` (File System Access API + fallback). |

---

## 2. Core invariants

1. **Commands are the only legitimate mutator.** UI tools dispatch
   commands via `DocumentStore.dispatch(cmd)`. Direct writes to the
   `Document` returned by `getState()` are not supported and break
   undo/redo.
2. **All entities have stable string IDs.** References between
   entities (bone→parent, slot→bone, slot→attachment, track→bone,
   transition→state) are by ID. Arrays of IDs (`slotOrder`,
   `rootBoneIds`, `keyframeIds`) preserve order. Indices are
   computed at export time only.
3. **Structural sharing.** `produceWithPatches` (Immer) returns the
   *same* sub-trees when they didn't change — references are stable for
   reactive frameworks (Zustand selectors, React `useSyncExternalStore`).
4. **Inverse patches, not snapshots.** Each command stores its forward
   `patches` and `inversePatches`. Memory cost is proportional to the
   change, not the document.
5. **Selection lives outside the document.** Navigation, hover, and
   single-click selection do not pollute undo. Tools that need
   undoable selection embed selection snapshots inside the command
   payload.
6. **Schema versioning.** Every `Document` carries an integer
   `version`. Loaders must call `migrate()` after `documentFromJSON()`.

---

## 3. Lifecycle

```ts
import {
  createDocument,
  DocumentStore,
  SelectionStore,
  addBone,
  setBoneTransform,
} from '@s2d/document';

// 1. Boot
const store = new DocumentStore(createDocument({ name: 'Hero' }));
const selection = new SelectionStore();

// 2. Mutate via commands
store.dispatch(addBone({ name: 'root', parentId: null }));
const rootId = Object.keys(store.getState().skeleton.bones)[0]!;
selection.selectOne({ kind: 'bone', id: rootId });

store.dispatch(setBoneTransform({
  id: rootId,
  bind: { position: [100, 200], rotation: 0.5 },
}));

// 3. Undo / redo
store.undo();      // reverts the transform
store.redo();      // re-applies it
store.canUndo();   // → true

// 4. Subscribe (pub-sub)
const off = store.subscribe((doc, event) => {
  console.log(event.kind, doc.version);
});
off();             // unsubscribe
```

### Persistence

```ts
import { IndexedDBPersistence } from '@s2d/document/persistence/indexeddb';
import { saveToFile, openFromFile }
  from '@s2d/document/persistence/file-system';

const persistence = new IndexedDBPersistence();
persistence.bind(store);                       // autosave every 5s while dirty

await saveToFile(store.getState());            // .s2dproj via FSA API
const loaded = await openFromFile();
store.replace(loaded);
```

---

## 4. Coalescing

The `UndoStack` collapses consecutive commands with the same
`coalesceKey` arriving within `coalesceWindowMs` (default 500 ms). The
built-in commands that mutate continuous-valued properties already set
useful keys:

| Command | Coalesce key |
|---|---|
| `setBoneTransform` | `bone/transform:<boneId>` |
| `setMeshVertices` | `mesh/setVertices:<meshId>` |
| `setMeshWeights` | `mesh/setWeights:<meshId>` |
| `setKeyframeValue` | `keyframe/setValue:<keyframeId>` |
| `setKeyframeTangent` | `keyframe/setTangent:<keyframeId>` |
| `setAnimationDuration` | `animation/setDuration:<animationId>` |
| `setCollectionOrigin` | `collection/origin:<collectionId>` |

This means dragging a vertex (one command per pointermove event) is
one undo entry, not 60.

---

## 5. Schema (selected)

See `src/types.ts` for the complete definition. High-level shape:

```ts
interface Document {
  id: string;
  version: number;                       // DOCUMENT_SCHEMA_VERSION
  meta: ProjectMeta;                     // name, canvas size, fps, timestamps
  assets: Record<Id, AssetRef>;
  skeleton: { rootBoneIds: Id[]; bones: Record<Id, BoneDoc> };
  meshes: Record<Id, MeshDoc>;
  slots:  Record<Id, SlotDoc>;
  slotOrder: Id[];                       // explicit draw order
  animations: Record<Id, AnimationDoc>;  // each owns its tracks + keyframes
  collections: Record<Id, CollectionDoc>;// Blender-style data-blocks
  collectionOrder: Id[];                 // outliner display order
  stateMachine: {
    states:      Record<Id, StateDoc>;
    transitions: Record<Id, TransitionDoc>;
    inputs:      Record<Id, InputDoc>;
    initialStateId: Id | null;
  };
}
```

All references are IDs. `BoneDoc.parentId` is `Id | null` (root).
`AnimationDoc` owns its `tracks` and `keyframes` maps — keyframes are
not shared across animations.

---

## 5a. Collections (Blender-style data-blocks)

Modeled on **Blender's Collection + Action** pairing. A `CollectionDoc`
groups everything that conceptually belongs to one imported asset
(typically: one image and the rig that deforms it):

```ts
interface CollectionDoc {
  id: Id;
  name: string;
  origin: { x: number; y: number };      // world-space placement of the collection
  rootBoneIds: Id[];                     // bones whose parentId === null
  slotIds: Id[];                         // slots belonging to this collection
  activeAnimationId: Id | null;          // the collection's bound Action
  visible: boolean;
  locked: boolean;
}
```

Every `BoneDoc`, `SlotDoc`, and `MeshDoc` carries a `collectionId: Id`
field so "which collection does this entity belong to?" is O(1). Every
`AnimationDoc` carries `collectionId: Id | null` — animations are
normally scoped to a single collection (like a Blender Action attached
to a data-block), but a `null` value is allowed for a legacy/global
animation that pre-dates collections.

### Origin vs. keyframes

The collection's `origin` is a **world-space offset only**. Animation
curves are authored in collection-local space, so moving a collection in
the canvas does *not* mutate any recorded keyframe value. This matches
how a Blender Action authored on one armature can be re-targeted simply
by moving the parent Collection's empty.

### Cascade behavior

`removeCollection({ id })` deletes the collection and cascades to:
- every bone whose `collectionId === id` (and any descendants by parent);
- every slot whose `collectionId === id` (also splicing `slotOrder`);
- every mesh whose `collectionId === id`;
- every animation whose `collectionId === id` (their tracks + keyframes
  go with them, since `AnimationDoc` owns those maps);
- the `collectionOrder` entry itself.

Legacy animations with `collectionId: null` survive.

### Creation defaults

`createDocument()` seeds a single `"Default"` collection so that adding
bones/slots/meshes to a freshly-created document is always valid. The
helper commands `addBone` / `addSlot` / `addMesh` accept an optional
`collectionId`; if omitted they fall back to the first collection in
`collectionOrder` (and will mint a `"Default"` collection in place if
the document somehow has none).

---

## 6. Migrations

```ts
import { registerMigration, migrate, DOCUMENT_SCHEMA_VERSION } from '@s2d/document';

registerMigration(1, 2, (doc) => ({
  ...doc,
  // ...transformation...
  version: 2,
}));

const migrated = migrate(loaded, DOCUMENT_SCHEMA_VERSION);
```

Migrations are pure functions — they must not depend on globals.

---

## 7. Dependencies (declared, not installed at this stage)

| Package | Why |
|---|---|
| `immer` | Copy-on-write drafts + automatic patch generation. |
| `dexie` | Ergonomic IndexedDB wrapper for persistence. |
| `nanoid` | URL-safe stable IDs. |

No `@s2d/*` deps — this is the floor of the dependency graph.

---

## 8. Non-goals

- No runtime sampling, no rendering, no asset packing — those live in
  their own modules.
- No real-time multi-user collaboration. The document is a local-first
  immutable snapshot. (CRDT layer is a future v2 concern.)
- No live IK solve in the document model. IK constraints are stored as
  data; solving happens at export-bake time in module 16.
