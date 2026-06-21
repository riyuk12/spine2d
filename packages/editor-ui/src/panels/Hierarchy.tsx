import { useCallback, useMemo, useState, type ComponentType } from 'react';
import {
  ChevronRight,
  ChevronDown,
  Box,
  Bone as BoneIcon,
  Image as ImageIcon,
  Grid3x3,
  Layers,
} from 'lucide-react';
import { Panel } from '../widgets/Panel';
import { useUIStore, type SelectionKind } from '../store/uiStore';

export type SceneNodeKind = 'character' | 'bone' | 'slot' | 'mesh' | 'group';

export interface SceneNode {
  id: string;
  name: string;
  kind: SceneNodeKind;
  children?: SceneNode[];
}

const KIND_ICON: Record<SceneNodeKind, ComponentType<{ size?: number }>> = {
  character: Box,
  bone: BoneIcon,
  slot: ImageIcon,
  mesh: Grid3x3,
  group: Layers,
};

const KIND_TO_SELECTION: Record<SceneNodeKind, SelectionKind> = {
  character: 'none',
  bone: 'bone',
  slot: 'slot',
  mesh: 'mesh',
  group: 'none',
};

interface RowProps {
  node: SceneNode;
  depth: number;
  selectedId: string | null;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  onSelect: (node: SceneNode) => void;
  onReparent: (sourceId: string, targetId: string) => void;
}

function Row({
  node,
  depth,
  selectedId,
  expanded,
  onToggle,
  onSelect,
  onReparent,
}: RowProps): JSX.Element {
  const isExpanded = expanded.has(node.id);
  const hasChildren = !!node.children?.length;
  const Icon = KIND_ICON[node.kind];
  const selected = selectedId === node.id;

  return (
    <>
      <div
        role="treeitem"
        aria-expanded={hasChildren ? isExpanded : undefined}
        aria-selected={selected}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData('text/x-s2d-node', node.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('text/x-s2d-node')) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
          }
        }}
        onDrop={(e) => {
          const sourceId = e.dataTransfer.getData('text/x-s2d-node');
          if (sourceId && sourceId !== node.id) {
            e.preventDefault();
            onReparent(sourceId, node.id);
          }
        }}
        onClick={() => onSelect(node)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          height: 'var(--s2d-row-h)',
          padding: `0 6px 0 ${4 + depth * 12}px`,
          cursor: 'pointer',
          fontSize: 'var(--s2d-fs-md)',
          color: selected ? 'var(--s2d-text-1)' : 'var(--s2d-text-2)',
          background: selected ? 'var(--s2d-accent-bg)' : 'transparent',
          borderLeft: selected
            ? '2px solid var(--s2d-accent)'
            : '2px solid transparent',
        }}
        onPointerEnter={(e) => {
          if (!selected)
            (e.currentTarget as HTMLElement).style.background =
              'var(--s2d-bg-hover)';
        }}
        onPointerLeave={(e) => {
          if (!selected)
            (e.currentTarget as HTMLElement).style.background = 'transparent';
        }}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (hasChildren) onToggle(node.id);
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 14,
            height: 14,
            visibility: hasChildren ? 'visible' : 'hidden',
            color: 'var(--s2d-text-3)',
          }}
          aria-label={isExpanded ? 'Collapse' : 'Expand'}
        >
          {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </button>
        <Icon size={12} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {node.name}
        </span>
      </div>
      {hasChildren && isExpanded && node.children?.map((c) => (
        <Row
          key={c.id}
          node={c}
          depth={depth + 1}
          selectedId={selectedId}
          expanded={expanded}
          onToggle={onToggle}
          onSelect={onSelect}
          onReparent={onReparent}
        />
      ))}
    </>
  );
}

export interface HierarchyProps {
  /** Root nodes. */
  nodes: SceneNode[];
  /** Optional handler when user drag-reparents. */
  onReparent?: (sourceId: string, targetId: string) => void;
}

export function Hierarchy({ nodes, onReparent }: HierarchyProps): JSX.Element {
  const selection = useUIStore((s) => s.selection);
  const setSelection = useUIStore((s) => s.setSelection);

  const allIds = useMemo(() => collectIds(nodes), [nodes]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(allIds));

  const toggle = useCallback((id: string) => {
    setExpanded((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleSelect = useCallback(
    (node: SceneNode) => {
      setSelection({
        kind: KIND_TO_SELECTION[node.kind],
        id: node.id,
        label: node.name,
      });
    },
    [setSelection],
  );

  const handleReparent = useCallback(
    (sourceId: string, targetId: string) => {
      onReparent?.(sourceId, targetId);
    },
    [onReparent],
  );

  return (
    <Panel title="Hierarchy" flush>
      <div role="tree" style={{ padding: '4px 0' }}>
        {nodes.map((n) => (
          <Row
            key={n.id}
            node={n}
            depth={0}
            selectedId={selection.id}
            expanded={expanded}
            onToggle={toggle}
            onSelect={handleSelect}
            onReparent={handleReparent}
          />
        ))}
      </div>
    </Panel>
  );
}

function collectIds(nodes: SceneNode[]): string[] {
  const out: string[] = [];
  const walk = (n: SceneNode) => {
    out.push(n.id);
    n.children?.forEach(walk);
  };
  nodes.forEach(walk);
  return out;
}
