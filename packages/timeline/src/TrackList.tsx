/**
 * TrackList — left-side panel listing tracks grouped by entity.
 *
 * Groups (e.g. "Bone arm") expand to show one row per (property) track. The
 * outer list is virtualized via @tanstack/react-virtual; only the visible
 * rows are mounted, which keeps the DOM count bounded regardless of how
 * many tracks the animation has.
 *
 * Each row has visibility / lock toggles, a color swatch indicating the
 * property type, and emits selection events to the parent timeline.
 */

import { useMemo, useRef, type CSSProperties } from 'react';
// @ts-ignore — treat @tanstack/react-virtual as installed at app level
import { useVirtualizer } from '@tanstack/react-virtual';
import type { AnimationDoc, Document, Id, TrackDoc } from '@s2d/document';
import { colorForTrack, ROW_HEIGHT } from './keyframe-render.js';

export interface TrackRow {
  kind: 'group' | 'track';
  /** Stable key per row. */
  key: string;
  /** Display label (e.g. "Bone arm", "Translate X"). */
  label: string;
  /** For 'group' rows, the entity id (bone/slot/mesh id). */
  groupId?: string;
  /** For 'track' rows, the underlying track doc. */
  track?: TrackDoc;
  /** Indentation depth. */
  depth: number;
}

export interface TrackListState {
  /** Set of collapsed group ids. */
  collapsed: ReadonlySet<string>;
  /** Set of track IDs the user has hidden in the viewport. */
  hidden: ReadonlySet<Id>;
  /** Set of track IDs the user has locked (no edits). */
  locked: ReadonlySet<Id>;
}

export interface TrackListProps {
  doc: Document;
  animation: AnimationDoc;
  state: TrackListState;
  width: number;
  height: number;
  rowHeight?: number;
  /** Selected entity id from the document selection store (for highlight). */
  selectedEntityId?: Id | null;
  onToggleCollapsed: (groupId: string) => void;
  onToggleHidden: (trackId: Id) => void;
  onToggleLocked: (trackId: Id) => void;
  onSelectTrack?: (trackId: Id, event: { shift: boolean; meta: boolean }) => void;
  /**
   * Scroll-sync hook — when the virtualizer's scrollTop changes the timeline
   * needs to scroll the dope-sheet canvas by the same amount.
   */
  onScrollTopChange?: (scrollTop: number) => void;
}

/**
 * Flatten the animation's tracks into a list of (group + child) rows,
 * honoring the collapsed set. The result is what we feed the virtualizer.
 */
export function buildTrackRows(
  animation: AnimationDoc,
  collapsed: ReadonlySet<string>,
  doc: Document,
): TrackRow[] {
  const rows: TrackRow[] = [];
  // Group key derivation.
  const groupKey = (t: TrackDoc): { id: string; label: string } => {
    const tgt = t.target;
    switch (tgt.kind) {
      case 'bone': {
        const name = doc.skeleton.bones[tgt.boneId]?.name ?? tgt.boneId;
        return { id: `bone:${tgt.boneId}`, label: `Bone "${name}"` };
      }
      case 'slot-color':
      case 'slot-attachment': {
        const name = doc.slots[tgt.slotId]?.name ?? tgt.slotId;
        return { id: `slot:${tgt.slotId}`, label: `Slot "${name}"` };
      }
      case 'deform': {
        const name = doc.meshes[tgt.meshId]?.name ?? tgt.meshId;
        return { id: `mesh:${tgt.meshId}`, label: `Mesh "${name}"` };
      }
      case 'draw-order':
        return { id: 'draw-order', label: 'Draw Order' };
      case 'event':
        return { id: 'events', label: 'Events' };
    }
  };

  // Bucket tracks by group preserving insertion order of first appearance.
  const groups = new Map<string, { label: string; tracks: TrackDoc[] }>();
  const trackArr = Object.values(animation.tracks);
  for (const t of trackArr) {
    const { id, label } = groupKey(t);
    let g = groups.get(id);
    if (!g) {
      g = { label, tracks: [] };
      groups.set(id, g);
    }
    g.tracks.push(t);
  }

  for (const [gid, g] of groups) {
    rows.push({
      kind: 'group',
      key: gid,
      label: g.label,
      groupId: gid,
      depth: 0,
    });
    if (collapsed.has(gid)) continue;
    for (const t of g.tracks) {
      rows.push({
        kind: 'track',
        key: t.id,
        label: trackLabel(t),
        track: t,
        depth: 1,
      });
    }
  }

  return rows;
}

function trackLabel(track: TrackDoc): string {
  const t = track.target;
  switch (t.kind) {
    case 'bone':
      return propertyLabel(t.property);
    case 'slot-color':
      return 'Color';
    case 'slot-attachment':
      return 'Attachment';
    case 'deform':
      return `Vertex ${t.vertexIndex} ${t.axis.toUpperCase()}`;
    case 'draw-order':
      return 'Order';
    case 'event':
      return t.name;
  }
}

function propertyLabel(p: string): string {
  switch (p) {
    case 'translateX':
      return 'Translate X';
    case 'translateY':
      return 'Translate Y';
    case 'rotate':
      return 'Rotate';
    case 'scaleX':
      return 'Scale X';
    case 'scaleY':
      return 'Scale Y';
    case 'shearX':
      return 'Shear X';
    case 'shearY':
      return 'Shear Y';
    default:
      return p;
  }
}

export function TrackList(props: TrackListProps): JSX.Element {
  const {
    doc,
    animation,
    state,
    width,
    height,
    rowHeight = ROW_HEIGHT,
    onToggleCollapsed,
    onToggleHidden,
    onToggleLocked,
    onSelectTrack,
    onScrollTopChange,
  } = props;

  const parentRef = useRef<HTMLDivElement | null>(null);
  const rows = useMemo(
    () => buildTrackRows(animation, state.collapsed, doc),
    [animation, state.collapsed, doc],
  );

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => rowHeight,
    overscan: 8,
  });

  return (
    <div
      ref={parentRef}
      onScroll={(e) =>
        onScrollTopChange?.((e.currentTarget as HTMLDivElement).scrollTop)
      }
      style={{
        width,
        height,
        overflow: 'auto',
        background: 'var(--s2d-bg-1)',
        borderRight: '1px solid var(--s2d-border-1)',
        fontSize: 'var(--s2d-fs-sm, 12px)',
        color: 'var(--s2d-text-1)',
      }}
    >
      <div
        style={{
          height: virtualizer.getTotalSize(),
          width: '100%',
          position: 'relative',
        }}
      >
        {virtualizer.getVirtualItems().map((vrow) => {
          const row = rows[vrow.index];
          if (!row) return null;
          const style: CSSProperties = {
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            transform: `translateY(${vrow.start}px)`,
            height: vrow.size,
            display: 'flex',
            alignItems: 'center',
            paddingLeft: 4 + row.depth * 12,
            paddingRight: 4,
            borderBottom: '1px solid var(--s2d-border-1)',
            background:
              row.kind === 'group' ? 'var(--s2d-bg-2)' : 'transparent',
            cursor: row.kind === 'group' ? 'pointer' : 'default',
            userSelect: 'none',
            gap: 6,
          };

          if (row.kind === 'group') {
            const collapsed = state.collapsed.has(row.groupId!);
            return (
              <div
                key={row.key}
                style={style}
                onClick={() => onToggleCollapsed(row.groupId!)}
              >
                <span
                  style={{
                    display: 'inline-block',
                    width: 10,
                    textAlign: 'center',
                    color: 'var(--s2d-text-2)',
                  }}
                >
                  {collapsed ? '▸' : '▾'}
                </span>
                <span style={{ fontWeight: 600 }}>{row.label}</span>
              </div>
            );
          }

          const track = row.track!;
          const hidden = state.hidden.has(track.id);
          const locked = state.locked.has(track.id);

          return (
            <div
              key={row.key}
              style={style}
              onClick={(e) =>
                onSelectTrack?.(track.id, {
                  shift: e.shiftKey,
                  meta: e.metaKey || e.ctrlKey,
                })
              }
            >
              <span
                style={{
                  display: 'inline-block',
                  width: 8,
                  height: 8,
                  borderRadius: 2,
                  background: colorForTrack(track),
                  flex: '0 0 auto',
                }}
              />
              <span
                style={{
                  flex: 1,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  opacity: hidden ? 0.4 : 1,
                }}
              >
                {row.label}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleHidden(track.id);
                }}
                title={hidden ? 'Show' : 'Hide'}
                style={iconBtnStyle}
              >
                {hidden ? '◌' : '●'}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleLocked(track.id);
                }}
                title={locked ? 'Unlock' : 'Lock'}
                style={iconBtnStyle}
              >
                {locked ? '🔒' : '🔓'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const iconBtnStyle: CSSProperties = {
  background: 'transparent',
  border: 'none',
  color: 'var(--s2d-text-2)',
  cursor: 'pointer',
  fontSize: 10,
  padding: '0 2px',
  lineHeight: 1,
};
