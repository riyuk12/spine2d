/**
 * Timeline hotkey bindings.
 *
 * The editor-ui package owns the global `HotkeyRegistry`. This module
 * exports descriptors + a small `registerTimelineHotkeys(registry, handlers)`
 * helper that binds them all in the `timeline` context.
 *
 * Bindings:
 *   Space      — toggle play/pause
 *   K          — add keyframe at playhead for the inspector-selected property
 *   Delete /
 *   Backspace  — remove selected keyframes
 *   Shift+D    — duplicate selected keyframes (paste at playhead)
 *   I / O      — set loop in / out at playhead
 *   ←/→ , .    — step ±1 frame
 */

import type { HotkeyRegistry, HotkeyUnregister } from '@s2d/editor-ui';

export interface TimelineHotkeyHandlers {
  togglePlay: () => void;
  addKeyframe: () => void;
  deleteSelection: () => void;
  duplicateSelection: () => void;
  setLoopIn: () => void;
  setLoopOut: () => void;
  stepFrame: (delta: number) => void;
}

export const TIMELINE_CONTEXT = 'timeline';

/** Descriptor for cheat-sheet display. */
export interface TimelineHotkeyDescriptor {
  id: string;
  keys: string[];
  description: string;
}

export const TIMELINE_HOTKEYS: readonly TimelineHotkeyDescriptor[] = [
  { id: 'timeline.togglePlay', keys: ['Space'], description: 'Play / pause' },
  { id: 'timeline.addKeyframe', keys: ['K'], description: 'Add keyframe at playhead' },
  {
    id: 'timeline.deleteKeyframes',
    keys: ['Delete', 'Backspace'],
    description: 'Delete selected keyframes',
  },
  {
    id: 'timeline.duplicateKeyframes',
    keys: ['Shift+D'],
    description: 'Duplicate selected keyframes',
  },
  { id: 'timeline.setLoopIn', keys: ['I'], description: 'Set loop in at playhead' },
  { id: 'timeline.setLoopOut', keys: ['O'], description: 'Set loop out at playhead' },
  {
    id: 'timeline.stepFrame',
    keys: ['ArrowLeft', 'ArrowRight', ',', '.'],
    description: 'Step ±1 frame',
  },
];

/**
 * Register all timeline hotkeys with the given registry. Returns a
 * disposer that unregisters everything.
 */
export function registerTimelineHotkeys(
  registry: HotkeyRegistry,
  handlers: TimelineHotkeyHandlers,
  context: string = TIMELINE_CONTEXT,
): HotkeyUnregister {
  const offs: HotkeyUnregister[] = [];

  const bind = (key: string, fn: () => void, description: string): void => {
    offs.push(
      registry.register(key, () => fn(), {
        context,
        description,
      }),
    );
  };

  bind('Space', handlers.togglePlay, 'Play / pause');
  bind('K', handlers.addKeyframe, 'Add keyframe at playhead');
  bind('Delete', handlers.deleteSelection, 'Delete selected keyframes');
  bind('Backspace', handlers.deleteSelection, 'Delete selected keyframes');
  bind('Shift+D', handlers.duplicateSelection, 'Duplicate selected keyframes');
  bind('I', handlers.setLoopIn, 'Set loop in at playhead');
  bind('O', handlers.setLoopOut, 'Set loop out at playhead');
  bind('ArrowLeft', () => handlers.stepFrame(-1), 'Step back 1 frame');
  bind('ArrowRight', () => handlers.stepFrame(1), 'Step forward 1 frame');
  bind(',', () => handlers.stepFrame(-1), 'Step back 1 frame');
  bind('.', () => handlers.stepFrame(1), 'Step forward 1 frame');

  return () => {
    for (const off of offs) off();
  };
}
