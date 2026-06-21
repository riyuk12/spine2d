/**
 * Timeline — top-level composition.
 *
 * Subscribes to a `DocumentStore`, reads the currently-active animation,
 * and composes:
 *
 *   ┌────────────────────────────────────────┐
 *   │ Transport bar                           │
 *   ├──────────┬──────────────────────────────┤
 *   │ TrackList│ TimeRuler                    │
 *   │ (virt.)  ├──────────────────────────────┤
 *   │          │ DopeSheet | CurveEditor      │
 *   └──────────┴──────────────────────────────┘
 *
 * The component owns: zoom, scroll, mode (dope|curve), keyframe selection,
 * collapsed/hidden/locked sets for the track list, the playback controller,
 * and an auto-key manager. All keyframe edits flow through `DocumentStore`
 * commands; rapid drag changes coalesce via `Coalescer` so a single user
 * gesture produces a single undo entry.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  addKeyframe,
  removeKeyframe,
  setKeyframeTangent,
  setKeyframeValue,
  type AnimationDoc,
  type DocumentStore,
  type Id,
  type InterpolationType,
  type KeyframeDoc,
} from '@s2d/document';
import { TimeRuler } from './TimeRuler.js';
import { Playhead, type PlayheadSnap } from './Playhead.js';
import { TrackList, type TrackListState } from './TrackList.js';
import { DopeSheet } from './DopeSheet.js';
import { CurveEditor } from './CurveEditor.js';
import { Transport } from './transport.js';
import { PlaybackController } from './playback.js';
import { AutoKeyManager } from './auto-key.js';
import { Coalescer } from './coalesce.js';
import { KeyframeSelection } from './selection.js';
import {
  clampZoom,
  DEFAULT_ZOOM,
  pxToTime,
  type Viewport,
} from './viewport.js';

export type TimelineMode = 'dope' | 'curve';

export interface TimelineProps {
  store: DocumentStore;
  /** ID of the currently-edited animation in the document. */
  animationId: Id;
  /** Layout sizing. */
  width: number;
  height: number;
  /** Width of the left TrackList panel (px). */
  trackListWidth?: number;
  /** Initial mode — caller-controlled via prop or internal state. */
  initialMode?: TimelineMode;
  /** Optional playhead snap policy override. */
  snap?: PlayheadSnap;
  /**
   * Optional callback receiving the current action bundle on every render.
   * Hosts use this to wire timeline hotkeys (see `registerTimelineHotkeys`)
   * to the same actions the in-component UI invokes.
   */
  onActions?: (actions: TimelineActions) => void;
  /**
   * Controlled playhead time (seconds). When provided, the Timeline reads
   * this as the canonical playhead instead of using its own internal state.
   * Pair with `onPlayheadChange` so user scrubbing flows back to the host.
   */
  playheadTime?: number;
  /** Fired whenever the user scrubs or plays the playhead. */
  onPlayheadChange?: (t: number) => void;
}

const HEADER_H = 30; // transport
const RULER_H = 24;

export function Timeline(props: TimelineProps): JSX.Element {
  const {
    store,
    animationId,
    width,
    height,
    trackListWidth = 220,
    initialMode = 'dope',
    snap,
    onActions,
    playheadTime: controlledPlayhead,
    onPlayheadChange,
  } = props;

  // Re-render on document changes.
  const [doc, setDoc] = useState(() => store.getState());
  useEffect(() => store.subscribe((next) => setDoc(next)), [store]);

  const animation = doc.animations[animationId];
  const fps = doc.meta.fps || 60;
  const duration = animation?.duration ?? 0;

  // --- Viewport state -------------------------------------------------------
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [scroll, setScroll] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);

  const dopeWidth = Math.max(0, width - trackListWidth);
  const viewport = useMemo<Viewport>(
    () => ({ zoom, scroll, width: dopeWidth }),
    [zoom, scroll, dopeWidth],
  );

  // --- Mode + track-list state ---------------------------------------------
  const [mode, setMode] = useState<TimelineMode>(initialMode);
  const [trackState, setTrackState] = useState<TrackListState>({
    collapsed: new Set(),
    hidden: new Set(),
    locked: new Set(),
  });

  // --- Keyframe selection (separate store) ---------------------------------
  const selection = useMemo(() => new KeyframeSelection(), []);

  // --- Playhead + playback controller --------------------------------------
  // If the host passes a controlled `playheadTime` prop, we mirror it into
  // local state on every render. User-scrub events still update local state
  // and call `onPlayheadChange` so the host can echo back the new value.
  const [playheadInternal, setPlayheadInternal] = useState(controlledPlayhead ?? 0);
  const playhead = controlledPlayhead !== undefined ? controlledPlayhead : playheadInternal;
  const setPlayhead = (t: number): void => {
    setPlayheadInternal(t);
    onPlayheadChange?.(t);
  };
  // Sync internal state when external prop changes.
  useEffect(() => {
    if (controlledPlayhead !== undefined) {
      setPlayheadInternal(controlledPlayhead);
    }
  }, [controlledPlayhead]);
  const playback = useMemo(
    () => new PlaybackController({ duration, loop: false }),
    // intentionally only on mount — duration changes pushed via setDuration
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => {
    playback.setDuration(duration);
  }, [duration, playback]);

  useEffect(() => {
    const off = playback.subscribe((t) => setPlayhead(t));
    return () => {
      off();
      playback.dispose();
    };
  }, [playback]);

  // --- Loop region ----------------------------------------------------------
  const [loopStart, setLoopStart] = useState<number | undefined>(
    animation?.loopStart,
  );
  const [loopEnd, setLoopEnd] = useState<number | undefined>(animation?.loopEnd);
  useEffect(() => {
    setLoopStart(animation?.loopStart);
    setLoopEnd(animation?.loopEnd);
  }, [animation?.loopStart, animation?.loopEnd]);

  // --- Coalescer for retime / tangent drag ---------------------------------
  const retimeCoalescer = useRef<Coalescer<{
    animationId: Id;
    trackId: Id;
    keyframeId: Id;
    time: number;
  }>>(
    new Coalescer((_key, latest) => {
      const anim = store.getState().animations[latest.animationId];
      const kf = anim?.keyframes[latest.keyframeId];
      if (!kf) return;
      store.dispatch(
        setKeyframeValue({
          animationId: latest.animationId,
          keyframeId: latest.keyframeId,
          value: kf.value,
          time: latest.time,
          trackId: latest.trackId,
        }),
      );
    }),
  ).current;

  const tangentCoalescer = useRef<Coalescer<{
    animationId: Id;
    keyframeId: Id;
    side: 'in' | 'out';
    tangent: { dt: number; dv: number };
  }>>(
    new Coalescer((_key, latest) => {
      store.dispatch(
        setKeyframeTangent({
          animationId: latest.animationId,
          keyframeId: latest.keyframeId,
          [latest.side === 'in' ? 'inTangent' : 'outTangent']: latest.tangent,
        }),
      );
    }),
  ).current;

  // --- AutoKeyManager -------------------------------------------------------
  const [autoKey, setAutoKey] = useState(false);
  const autoKeyMgr = useMemo(
    () =>
      new AutoKeyManager(
        (cmd) => store.dispatch(cmd),
        (animId, trackId, time, tol) => {
          const anim = store.getState().animations[animId];
          if (!anim) return null;
          const track = anim.tracks[trackId];
          if (!track) return null;
          for (const kid of track.keyframeIds) {
            const kf = anim.keyframes[kid];
            if (kf && Math.abs(kf.time - time) <= tol) return kf;
          }
          return null;
        },
      ),
    [store],
  );
  useEffect(() => {
    autoKeyMgr.setEnabled(autoKey);
  }, [autoKey, autoKeyMgr]);
  useEffect(() => {
    autoKeyMgr.setPlayhead(playhead);
  }, [playhead, autoKeyMgr]);

  // --- Handlers -------------------------------------------------------------
  const onWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>): void => {
      if (e.ctrlKey || e.metaKey) {
        // Zoom around the mouse pointer.
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - rect.left - trackListWidth;
        const focusTime = pxToTime({ zoom, scroll, width: dopeWidth }, x);
        const next = clampZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
        const newScroll = focusTime - x / next;
        setZoom(next);
        setScroll(Math.max(0, newScroll));
      } else if (e.shiftKey) {
        setScroll((s) => Math.max(0, s + e.deltaY / zoom));
      }
    },
    [zoom, scroll, dopeWidth, trackListWidth],
  );

  const handleScrub = useCallback(
    (t: number): void => {
      playback.scrubTo(t);
    },
    [playback],
  );

  const handleAddKeyframeAtPlayhead = useCallback(
    (trackId: Id, value: KeyframeDoc['value']): void => {
      store.dispatch(
        addKeyframe({
          animationId,
          trackId,
          keyframe: {
            time: playhead,
            value,
            interpolation: 'linear',
          },
        }),
      );
    },
    [store, animationId, playhead],
  );

  const handleDeleteSelection = useCallback((): void => {
    const refs = selection.list();
    for (const r of refs) {
      store.dispatch(
        removeKeyframe({
          animationId,
          trackId: r.trackId,
          keyframeId: r.keyframeId,
        }),
      );
    }
    selection.clear();
  }, [selection, store, animationId]);

  const handleDuplicateSelection = useCallback((): void => {
    const refs = selection.list();
    const anim = store.getState().animations[animationId];
    if (!anim) return;
    for (const r of refs) {
      const kf = anim.keyframes[r.keyframeId];
      if (!kf) continue;
      // Dispatch addKeyframe at the playhead with the same value/interp.
      // Note: command picks the new id; we can't easily reference it here,
      // so selection isn't updated with the duplicates. Acceptable.
      store.dispatch(
        addKeyframe({
          animationId,
          trackId: r.trackId,
          keyframe: {
            time: playhead,
            value: Array.isArray(kf.value) ? [...kf.value] : kf.value,
            interpolation: kf.interpolation,
            ...(kf.inTangent ? { inTangent: { ...kf.inTangent } } : {}),
            ...(kf.outTangent ? { outTangent: { ...kf.outTangent } } : {}),
          },
        }),
      );
    }
  }, [selection, store, animationId, playhead]);

  const handleSetLoopIn = useCallback(
    () => setLoopStart(playhead),
    [playhead],
  );
  const handleSetLoopOut = useCallback(() => setLoopEnd(playhead), [playhead]);

  const handlePlayToggle = useCallback((): void => {
    if (playback.isPlaying()) playback.pause();
    else playback.play(playback.getDirection());
  }, [playback]);

  const handleStop = useCallback(() => playback.stop(), [playback]);

  const handleStep = useCallback(
    (delta: number) => playback.stepFrames(delta, fps),
    [playback, fps],
  );

  // Expose actions to the host so they can be bound to hotkeys.
  useEffect(() => {
    onActions?.({
      togglePlay: handlePlayToggle,
      addKeyframe: handleAddKeyframeAtPlayhead,
      deleteSelection: handleDeleteSelection,
      duplicateSelection: handleDuplicateSelection,
      setLoopIn: handleSetLoopIn,
      setLoopOut: handleSetLoopOut,
      stepFrame: handleStep,
    });
  }, [
    onActions,
    handlePlayToggle,
    handleAddKeyframeAtPlayhead,
    handleDeleteSelection,
    handleDuplicateSelection,
    handleSetLoopIn,
    handleSetLoopOut,
    handleStep,
  ]);

  // --- Render ---------------------------------------------------------------
  if (!animation) {
    return (
      <div
        style={{
          width,
          height,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--s2d-text-3, #6c7384)',
          background: 'var(--s2d-bg-1, #15171c)',
          fontSize: 12,
        }}
      >
        No animation selected
      </div>
    );
  }

  const bodyH = height - HEADER_H - RULER_H;

  const wrapperStyle: CSSProperties = {
    width,
    height,
    display: 'flex',
    flexDirection: 'column',
    background: 'var(--s2d-bg-1, #15171c)',
    border: '1px solid var(--s2d-border-1, #232732)',
    overflow: 'hidden',
    fontFamily: 'var(--s2d-font, system-ui, sans-serif)',
  };

  return (
    <div style={wrapperStyle} onWheel={onWheel}>
      <Transport
        isPlaying={playback.isPlaying()}
        direction={playback.getDirection()}
        loop={playback.loop}
        autoKey={autoKey}
        fps={fps}
        time={playhead}
        duration={duration}
        onPlayToggle={handlePlayToggle}
        onStop={handleStop}
        onStep={handleStep}
        onSetDirection={(d) => playback.play(d)}
        onLoopToggle={() => playback.setLoop(!playback.loop)}
        onAutoKeyToggle={() => setAutoKey((v) => !v)}
        onFpsChange={() => {
          /* fps is owned by document.meta; caller may dispatch a command */
        }}
        extras={
          <span style={{ display: 'inline-flex', gap: 4 }}>
            <button
              type="button"
              onClick={() => setMode('dope')}
              style={modeBtn(mode === 'dope')}
            >
              Dope
            </button>
            <button
              type="button"
              onClick={() => setMode('curve')}
              style={modeBtn(mode === 'curve')}
            >
              Curves
            </button>
          </span>
        }
      />

      <div style={{ display: 'flex', flex: '0 0 auto' }}>
        <div
          style={{
            width: trackListWidth,
            height: RULER_H,
            background: 'var(--s2d-bg-2, #1c1f26)',
            borderRight: '1px solid var(--s2d-border-1, #232732)',
          }}
        />
        <TimeRuler
          viewport={viewport}
          fps={fps}
          playhead={playhead}
          {...(loopStart !== undefined ? { loopStart } : {})}
          {...(loopEnd !== undefined ? { loopEnd } : {})}
          onScrub={handleScrub}
          onLoopStartChange={setLoopStart}
          onLoopEndChange={setLoopEnd}
        />
      </div>

      <div style={{ display: 'flex', flex: 1, minHeight: 0, position: 'relative' }}>
        <TrackList
          doc={doc}
          animation={animation}
          state={trackState}
          width={trackListWidth}
          height={bodyH}
          onToggleCollapsed={(gid) => {
            setTrackState((s) => {
              const c = new Set(s.collapsed);
              if (c.has(gid)) c.delete(gid);
              else c.add(gid);
              return { ...s, collapsed: c };
            });
          }}
          onToggleHidden={(tid) => {
            setTrackState((s) => {
              const h = new Set(s.hidden);
              if (h.has(tid)) h.delete(tid);
              else h.add(tid);
              return { ...s, hidden: h };
            });
          }}
          onToggleLocked={(tid) => {
            setTrackState((s) => {
              const l = new Set(s.locked);
              if (l.has(tid)) l.delete(tid);
              else l.add(tid);
              return { ...s, locked: l };
            });
          }}
          onScrollTopChange={setScrollTop}
        />

        <div style={{ flex: 1, position: 'relative', minWidth: 0 }}>
          {mode === 'dope' ? (
            <DopeSheet
              doc={doc}
              animation={animation}
              viewport={viewport}
              height={bodyH}
              scrollTop={scrollTop}
              fps={fps}
              trackState={trackState}
              selection={selection}
              onRetime={(moves, gesture) => {
                if (gesture === 'start') retimeCoalescer.begin();
                else if (gesture === 'end') retimeCoalescer.end();
                for (const m of moves) {
                  retimeCoalescer.push(`${m.trackId}|${m.keyframeId}`, {
                    animationId,
                    trackId: m.trackId,
                    keyframeId: m.keyframeId,
                    time: m.time,
                  });
                }
              }}
            />
          ) : (
            <CurveEditor
              animation={animation}
              trackIds={trackIdsFromSelection(selection, animation)}
              viewport={viewport}
              height={bodyH}
              selection={selection}
              onTangentChange={(kid, side, tangent, gesture) => {
                if (gesture === 'start') tangentCoalescer.begin();
                else if (gesture === 'end') tangentCoalescer.end();
                tangentCoalescer.push(`${kid}|${side}`, {
                  animationId,
                  keyframeId: kid,
                  side,
                  tangent,
                });
              }}
            />
          )}
          <Playhead
            viewport={viewport}
            fps={fps}
            time={playhead}
            height={bodyH}
            {...(snap !== undefined ? { snap } : {})}
            onTimeChange={handleScrub}
          />
        </div>
      </div>

      {/*
       * Hotkeys are intentionally NOT auto-bound here — the host editor
       * registers them via `registerTimelineHotkeys(registry, {...})` with
       * handlers that route to the same actions exposed above. This keeps
       * the timeline embeddable in apps that own their own hotkey
       * registry. See `hotkeys.ts`.
       */}
    </div>
  );
}

/**
 * Bundle of action handlers a host can pass to `registerTimelineHotkeys`.
 *
 * The host wires this up by exposing the same callbacks the `Timeline`
 * uses internally (add/delete/duplicate at playhead, set loop in/out,
 * step frame, toggle playback). See `hotkeys.ts`.
 */
export interface TimelineActions {
  togglePlay: () => void;
  addKeyframe: (trackId: string, value: KeyframeDoc['value']) => void;
  deleteSelection: () => void;
  duplicateSelection: () => void;
  setLoopIn: () => void;
  setLoopOut: () => void;
  stepFrame: (delta: number) => void;
}

function modeBtn(active: boolean): CSSProperties {
  return {
    background: active
      ? 'var(--s2d-accent-bg, rgba(110,123,255,0.16))'
      : 'var(--s2d-bg-2, #1c1f26)',
    color: active
      ? 'var(--s2d-accent-text, #b6beff)'
      : 'var(--s2d-text-1, #e6e8ee)',
    border: '1px solid var(--s2d-border-2, #2e3340)',
    borderRadius: 3,
    padding: '2px 8px',
    fontSize: 11,
    cursor: 'pointer',
  };
}

function trackIdsFromSelection(
  selection: KeyframeSelection,
  animation: AnimationDoc,
): string[] {
  const ids = new Set<string>();
  for (const r of selection.list()) ids.add(r.trackId);
  if (ids.size === 0) {
    // Fall back to all bezier-bearing tracks (so curve editor isn't blank).
    for (const id of Object.keys(animation.tracks)) ids.add(id);
  }
  return [...ids];
}

// Re-export common types for callers that import Timeline directly.
export type { InterpolationType };
