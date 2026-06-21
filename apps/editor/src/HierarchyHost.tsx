/**
 * Custom Collection-centric Hierarchy with per-row visibility (eye) toggles.
 *
 * Tree shape (Blender-style):
 *   ★ Collection           (kind: 'collection', has eye toggle)
 *     Mesh                 (kind: 'group')
 *       slot               (kind: 'slot')
 *     Skeleton             (kind: 'group')
 *       bone               (kind: 'bone', nestable)
 *
 * Click semantics:
 *   - leaf → primary-select + active collection
 *   - collection root / synthetic group → active collection, clear selection
 *
 * Eye toggle is collection-level (per design) — toggling it sets
 * `collection.visible` which SkinnedRenderer respects.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, ChevronRight, ChevronDown, Box, ImageIcon, Bone as BoneIcon, Layers, Grid3x3 } from 'lucide-react';
import { Panel } from '@s2d/editor-ui';
import { reparentBone, setCollectionVisible } from '@s2d/document';
import type {
  BoneDoc,
  CollectionDoc,
  Document,
  Id,
  SelectionItem,
} from '@s2d/document';
import { useAdapter, useDocument } from './adapters/DocumentContext';
import {
  resolveCollectionFromSelection,
  setActiveCollectionId,
  useActiveCollectionId,
} from './adapters/activeCollection';

// ---------------------------------------------------------------------------
// Tree model
// ---------------------------------------------------------------------------

type NodeKind = 'collection' | 'group' | 'slot' | 'mesh' | 'bone';

interface TreeNode {
  id: string;
  name: string;
  kind: NodeKind;
  /** Real document entity id (only different from `id` for synthetic groups). */
  entityId: string | null;
  /** The collection this node belongs to. */
  collectionId: Id;
  children?: TreeNode[];
  /** Whether this node owns a visibility toggle. */
  visible?: boolean;
  hasVisibilityToggle?: boolean;
}

const MESH_GROUP_PREFIX = '__mesh-group-';
const SKEL_GROUP_PREFIX = '__skel-group-';

function meshGroupId(cid: Id): string {
  return `${MESH_GROUP_PREFIX}${cid}`;
}
function skelGroupId(cid: Id): string {
  return `${SKEL_GROUP_PREFIX}${cid}`;
}

function buildBoneTree(doc: Document, rootBoneIds: readonly Id[], collectionId: Id): TreeNode[] {
  const byParent = new Map<Id | null, BoneDoc[]>();
  for (const b of Object.values(doc.skeleton.bones)) {
    if (b.collectionId !== collectionId) continue;
    const pid = b.parentId ?? null;
    const list = byParent.get(pid) ?? [];
    list.push(b);
    byParent.set(pid, list);
  }
  const recurse = (boneId: Id): TreeNode => {
    const bone = doc.skeleton.bones[boneId]!;
    const kids = byParent.get(boneId) ?? [];
    const node: TreeNode = {
      id: bone.id,
      name: bone.name,
      kind: 'bone',
      entityId: bone.id,
      collectionId,
    };
    if (kids.length > 0) node.children = kids.map((c) => recurse(c.id));
    return node;
  };
  return rootBoneIds.filter((id) => doc.skeleton.bones[id]).map((id) => recurse(id));
}

function buildSlotChildren(doc: Document, collection: CollectionDoc): TreeNode[] {
  return collection.slotIds
    .map((sid) => doc.slots[sid])
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .map((slot) => {
      let label = slot.name;
      if (slot.attachmentId) {
        const mesh = doc.meshes[slot.attachmentId];
        if (mesh) {
          const asset = mesh.assetId ? doc.assets[mesh.assetId] : null;
          label = asset?.name ?? mesh.name;
        }
      }
      return {
        id: slot.id,
        name: label,
        kind: 'slot' as const,
        entityId: slot.id,
        collectionId: collection.id,
      };
    });
}

export function buildTree(doc: Document, activeCid: Id | null): TreeNode[] {
  const out: TreeNode[] = [];
  for (const cid of doc.collectionOrder) {
    const c = doc.collections[cid];
    if (!c) continue;
    const isActive = c.id === activeCid;
    const meshGroup: TreeNode = {
      id: meshGroupId(c.id),
      name: 'Mesh',
      kind: 'group',
      entityId: null,
      collectionId: c.id,
      children: buildSlotChildren(doc, c),
    };
    const skelGroup: TreeNode = {
      id: skelGroupId(c.id),
      name: 'Skeleton',
      kind: 'group',
      entityId: null,
      collectionId: c.id,
      children: buildBoneTree(doc, c.rootBoneIds, c.id),
    };
    out.push({
      id: c.id,
      name: isActive ? `★ ${c.name}` : c.name,
      kind: 'collection',
      entityId: c.id,
      collectionId: c.id,
      visible: c.visible,
      hasVisibilityToggle: true,
      children: [meshGroup, skelGroup],
    });
  }
  return out;
}

function resolveClick(doc: Document, nodeId: string): {
  kind: 'collection-only' | 'leaf' | 'unknown';
  collectionId?: Id;
  selection?: SelectionItem;
} {
  if (nodeId.startsWith(MESH_GROUP_PREFIX)) {
    const cid = nodeId.slice(MESH_GROUP_PREFIX.length);
    return doc.collections[cid] ? { kind: 'collection-only', collectionId: cid } : { kind: 'unknown' };
  }
  if (nodeId.startsWith(SKEL_GROUP_PREFIX)) {
    const cid = nodeId.slice(SKEL_GROUP_PREFIX.length);
    return doc.collections[cid] ? { kind: 'collection-only', collectionId: cid } : { kind: 'unknown' };
  }
  if (doc.collections[nodeId]) {
    return { kind: 'collection-only', collectionId: nodeId };
  }
  const bone = doc.skeleton.bones[nodeId];
  if (bone) return { kind: 'leaf', collectionId: bone.collectionId, selection: { kind: 'bone', id: nodeId } };
  const slot = doc.slots[nodeId];
  if (slot) return { kind: 'leaf', collectionId: slot.collectionId, selection: { kind: 'slot', id: nodeId } };
  const mesh = doc.meshes[nodeId];
  if (mesh) return { kind: 'leaf', collectionId: mesh.collectionId, selection: { kind: 'mesh', id: nodeId } };
  return { kind: 'unknown' };
}

// ---------------------------------------------------------------------------
// Row renderer
// ---------------------------------------------------------------------------

interface RowProps {
  node: TreeNode;
  depth: number;
  selectedId: string | null;
  expanded: Set<string>;
  onSelect(node: TreeNode): void;
  onToggle(id: string): void;
  onToggleVisibility(collectionId: Id, visible: boolean): void;
}

function iconFor(kind: NodeKind): typeof Box {
  switch (kind) {
    case 'collection': return Box;
    case 'group': return Layers;
    case 'slot': return ImageIcon;
    case 'mesh': return Grid3x3;
    case 'bone': return BoneIcon;
  }
}

function Row({ node, depth, selectedId, expanded, onSelect, onToggle, onToggleVisibility }: RowProps): JSX.Element {
  const hasChildren = (node.children?.length ?? 0) > 0;
  const isExpanded = expanded.has(node.id);
  const isSelected = node.id === selectedId;
  const Icon = iconFor(node.kind);

  return (
    <>
      <div
        role="treeitem"
        aria-selected={isSelected}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(node);
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          padding: '2px 6px',
          paddingLeft: 6 + depth * 14,
          height: 22,
          cursor: 'pointer',
          fontSize: 'var(--s2d-fs-sm)',
          background: isSelected ? 'var(--s2d-select-bg, rgba(110,123,255,0.15))' : 'transparent',
          color: 'var(--s2d-text-1)',
          userSelect: 'none',
        }}
      >
        {/* Expand/collapse caret */}
        <span
          onClick={(e) => {
            e.stopPropagation();
            if (hasChildren) onToggle(node.id);
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            width: 14,
            visibility: hasChildren ? 'visible' : 'hidden',
            color: 'var(--s2d-text-3)',
          }}
        >
          {isExpanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        </span>
        <Icon size={12} color="var(--s2d-text-2)" />
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {node.name}
        </span>
        {/* Eye toggle, only on collection rows */}
        {node.hasVisibilityToggle && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleVisibility(node.collectionId, !node.visible);
            }}
            aria-label={node.visible ? 'Hide collection' : 'Show collection'}
            style={{
              background: 'transparent',
              border: 0,
              cursor: 'pointer',
              padding: 2,
              opacity: node.visible ? 0.85 : 0.45,
              color: 'var(--s2d-text-2)',
            }}
          >
            {node.visible ? <Eye size={12} /> : <EyeOff size={12} />}
          </button>
        )}
      </div>
      {hasChildren && isExpanded &&
        node.children!.map((child) => (
          <Row
            key={child.id}
            node={child}
            depth={depth + 1}
            selectedId={selectedId}
            expanded={expanded}
            onSelect={onSelect}
            onToggle={onToggle}
            onToggleVisibility={onToggleVisibility}
          />
        ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Host
// ---------------------------------------------------------------------------

function collectIds(nodes: TreeNode[]): string[] {
  const out: string[] = [];
  const visit = (n: TreeNode) => {
    out.push(n.id);
    n.children?.forEach(visit);
  };
  nodes.forEach(visit);
  return out;
}

export function HierarchyHost(): JSX.Element {
  const { store, selection } = useAdapter();
  const doc = useDocument();
  const activeCid = useActiveCollectionId();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const nodes = useMemo(() => buildTree(doc, activeCid), [doc, activeCid]);

  // Auto-expand newly added nodes (default: everything visible).
  useEffect(() => {
    const ids = collectIds(nodes);
    setExpanded((cur) => {
      const next = new Set(cur);
      let changed = false;
      for (const id of ids) {
        if (!next.has(id)) {
          next.add(id);
          changed = true;
        }
      }
      return changed ? next : cur;
    });
  }, [nodes]);

  // Mirror SelectionStore → local selectedId so the UI highlights match.
  useEffect(() => {
    const sync = () => {
      const primary = selection.getState().primary;
      setSelectedId(primary?.id ?? null);
    };
    sync();
    return selection.subscribe(sync);
  }, [selection]);

  const onSelect = useCallback(
    (node: TreeNode) => {
      const res = resolveClick(store.getState(), node.id);
      if (res.kind === 'collection-only' && res.collectionId) {
        setActiveCollectionId(res.collectionId);
        selection.clear();
        setSelectedId(node.id);
      } else if (res.kind === 'leaf' && res.collectionId && res.selection) {
        setActiveCollectionId(res.collectionId);
        selection.selectOne(res.selection);
        setSelectedId(res.selection.id);
      }
    },
    [store, selection],
  );

  const onToggle = useCallback((id: string) => {
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const onToggleVisibility = useCallback(
    (collectionId: Id, visible: boolean) => {
      store.dispatch(setCollectionVisible({ id: collectionId, visible }));
    },
    [store],
  );

  // Keep active collection in sync with external selection changes.
  useEffect(() => {
    const sync = () => {
      const cid = resolveCollectionFromSelection(store.getState(), selection.getState().primary);
      if (cid) setActiveCollectionId(cid);
    };
    return selection.subscribe(sync);
  }, [store, selection]);

  // Drag-reparent omitted in the custom tree for now — was rarely used and
  // re-added on demand if needed. The existing reparentBone command remains
  // exported for tools that want to dispatch it directly.
  void reparentBone;

  return (
    <Panel title="Hierarchy" flush>
      <div
        role="tree"
        style={{
          height: '100%',
          overflow: 'auto',
          padding: '4px 0',
          fontFamily: 'inherit',
        }}
      >
        {nodes.length === 0 ? (
          <div style={{ padding: 12, color: 'var(--s2d-text-3)', fontSize: 'var(--s2d-fs-sm)' }}>
            Import an image (File → Import Asset…) to get started.
          </div>
        ) : (
          nodes.map((n) => (
            <Row
              key={n.id}
              node={n}
              depth={0}
              selectedId={selectedId}
              expanded={expanded}
              onSelect={onSelect}
              onToggle={onToggle}
              onToggleVisibility={onToggleVisibility}
            />
          ))
        )}
      </div>
    </Panel>
  );
}
