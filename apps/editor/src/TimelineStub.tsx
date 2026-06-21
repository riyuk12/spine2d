/**
 * Mounts the real @s2d/timeline component, wired to the singleton store.
 *
 * The timeline is filtered to the active collection's `activeAnimationId`.
 * If that collection has no Action yet, an empty state with a "Create
 * Animation" button is shown that dispatches `addAnimation` +
 * `setActiveAnimationForCollection`.
 *
 * Three transport buttons live above the Timeline for Blender-style
 * keyframe insertion: single bone, bone + descendants, whole collection.
 * They mirror the K / Shift+K / Alt+K global hotkeys.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Diamond, FolderOpen, Play, Pause, Square } from 'lucide-react';
import { Panel } from '@s2d/editor-ui';
import { Timeline } from '@s2d/timeline';
import { addAnimation, setActiveAnimationForCollection, newId } from '@s2d/document';
import type { Id } from '@s2d/document';
import { useAdapter, useDocument } from './adapters/DocumentContext';
import { useActiveCollectionId } from './adapters/activeCollection';
import { insertKeyframes, type InsertScope } from './keyframe/insertKeyframes';
import { getPlayhead, setPlayhead, subscribe as subscribePlayhead } from './playback/playheadStore';
import { getPlaybackController } from './playback/playbackController';

interface KeyButtonProps {
  label: string;
  title: string;
  disabled: boolean;
  onClick: () => void;
  icon: JSX.Element;
}

function KeyButton(props: KeyButtonProps): JSX.Element {
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
      title={props.title}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding: '2px 8px',
        height: 24,
        background: 'var(--s2d-bg-2)',
        color: props.disabled ? 'var(--s2d-text-3)' : 'var(--s2d-text-1)',
        border: '1px solid var(--s2d-border-1)',
        borderRadius: 'var(--s2d-radius-1)',
        cursor: props.disabled ? 'not-allowed' : 'pointer',
        opacity: props.disabled ? 0.55 : 1,
        fontSize: 'var(--s2d-fs-sm)',
      }}
    >
      {props.icon}
      {props.label}
    </button>
  );
}

export function TimelineStub(): JSX.Element {
  const { store, selection } = useAdapter();
  const doc = useDocument();
  const activeCollectionId = useActiveCollectionId();

  // Track viewport size for the Timeline.
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 800, height: 200 });

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const r = entry.contentRect;
      setSize({ width: Math.max(200, r.width), height: Math.max(120, r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Selection subscription — drives K-button enablement.
  const [selectedBoneId, setSelectedBoneId] = useState<Id | null>(() => {
    const p = selection.getState().primary;
    return p && p.kind === 'bone' ? p.id : null;
  });
  useEffect(() => {
    const off = selection.subscribe((snap) => {
      const p = snap.primary;
      setSelectedBoneId(p && p.kind === 'bone' ? p.id : null);
    });
    return off;
  }, [selection]);

  // Resolve the animation to display. Prefer the active collection's
  // Action; fall back to the first animation in the document so legacy
  // single-collection projects keep working.
  const displayedAnimationId = useMemo<Id | null>(() => {
    if (activeCollectionId) {
      const c = doc.collections[activeCollectionId];
      if (c?.activeAnimationId && doc.animations[c.activeAnimationId]) {
        return c.activeAnimationId;
      }
      // active collection but no Action yet → render empty-state below.
      return null;
    }
    const ids = Object.keys(doc.animations);
    return ids[0] ?? null;
  }, [activeCollectionId, doc.animations, doc.collections]);

  const handleCreateAnimation = () => {
    const animationId = newId();
    if (activeCollectionId) {
      store.dispatch(
        addAnimation({
          id: animationId,
          name: 'Animation 1',
          duration: 2,
          collectionId: activeCollectionId,
        }),
      );
      store.dispatch(setActiveAnimationForCollection({ id: activeCollectionId, animationId }));
    } else {
      store.dispatch(addAnimation({ id: animationId, name: 'Default', duration: 2 }));
    }
  };

  const doInsert = (scope: InsertScope) => {
    insertKeyframes({
      store,
      selection,
      playheadTime: getPlayhead(),
      activeCollectionId,
      scope,
    });
  };

  const hasActiveCollection = activeCollectionId !== null;
  const canKeyBone = selectedBoneId !== null;
  const canKeyCollection = hasActiveCollection;

  // Mirror the global playheadStore so the Timeline scrubber reflects what
  // the SkinnedRenderer is sampling. Re-render on every store change.
  const [playheadTime, setPlayheadTime] = useState<number>(() => getPlayhead());
  useEffect(() => {
    const off = subscribePlayhead(() => setPlayheadTime(getPlayhead()));
    return off;
  }, []);

  // Play/pause local mirror — drives the global controller.
  const [isPlaying, setIsPlaying] = useState<boolean>(() => {
    const c = getPlaybackController();
    return c ? c.isPlaying() : false;
  });
  useEffect(() => {
    const off = subscribePlayhead(() => {
      const c = getPlaybackController();
      setIsPlaying(c ? c.isPlaying() : false);
    });
    return off;
  }, []);

  const onPlayPause = (): void => {
    const c = getPlaybackController();
    if (!c) return;
    c.togglePlay();
    setIsPlaying(c.isPlaying());
  };

  const onStop = (): void => {
    const c = getPlaybackController();
    if (!c) return;
    c.stop();
    setIsPlaying(false);
  };

  return (
    <Panel title="Timeline" flush>
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 8px',
            borderBottom: '1px solid var(--s2d-border-1)',
            background: 'var(--s2d-bg-1)',
          }}
        >
          <KeyButton
            label="Key"
            title="Insert keyframe for selected bone (K)"
            disabled={!canKeyBone}
            onClick={() => doInsert('bone')}
            icon={<Diamond size={12} />}
          />
          <KeyButton
            label="Key+Children"
            title="Insert keyframe for bone + descendants (Shift+K)"
            disabled={!canKeyBone}
            onClick={() => doInsert('bone+descendants')}
            icon={
              <span style={{ display: 'inline-flex', gap: 1 }}>
                <Diamond size={12} />
                <Diamond size={12} />
              </span>
            }
          />
          <KeyButton
            label="Key Collection"
            title="Insert keyframe for whole active collection (Alt+K)"
            disabled={!canKeyCollection}
            onClick={() => doInsert('collection')}
            icon={
              <span style={{ display: 'inline-flex', gap: 1 }}>
                <FolderOpen size={12} />
                <Diamond size={12} />
              </span>
            }
          />

          <span style={{ flex: 1 }} />

          <button
            type="button"
            onClick={onPlayPause}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            data-playback-play
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '2px 8px',
              height: 24,
              background: isPlaying
                ? 'var(--s2d-accent-bg, rgba(110,123,255,0.16))'
                : 'var(--s2d-bg-2)',
              color: 'var(--s2d-text-1)',
              border: '1px solid var(--s2d-border-1)',
              borderRadius: 'var(--s2d-radius-1)',
              cursor: 'pointer',
              fontSize: 'var(--s2d-fs-sm)',
            }}
          >
            {isPlaying ? <Pause size={12} /> : <Play size={12} />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop"
            data-playback-stop
            title="Stop"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '2px 8px',
              height: 24,
              background: 'var(--s2d-bg-2)',
              color: 'var(--s2d-text-1)',
              border: '1px solid var(--s2d-border-1)',
              borderRadius: 'var(--s2d-radius-1)',
              cursor: 'pointer',
              fontSize: 'var(--s2d-fs-sm)',
            }}
          >
            <Square size={12} />
          </button>
        </div>

        <div ref={wrapperRef} style={{ flex: 1, width: '100%', minHeight: 0 }}>
          {displayedAnimationId ? (
            <Timeline
              store={store}
              animationId={displayedAnimationId}
              width={size.width}
              height={size.height}
              playheadTime={playheadTime}
              onPlayheadChange={(t) => setPlayhead(t)}
            />
          ) : (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                height: '100%',
                gap: 12,
                color: 'var(--s2d-text-3)',
                fontSize: 'var(--s2d-fs-sm)',
              }}
            >
              <div>
                {activeCollectionId
                  ? 'This collection has no animation yet.'
                  : 'No animations yet.'}
              </div>
              <button
                type="button"
                onClick={handleCreateAnimation}
                style={{
                  padding: '6px 12px',
                  background: 'var(--s2d-accent)',
                  color: 'white',
                  border: 0,
                  borderRadius: 4,
                  cursor: 'pointer',
                  fontSize: 'var(--s2d-fs-sm)',
                }}
              >
                Create Animation
              </button>
            </div>
          )}
        </div>
      </div>
    </Panel>
  );
}
