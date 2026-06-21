/**
 * KnifeTool unit tests.
 *
 * We mock the bare-minimum ToolContext fields the tool actually reads:
 *   - `camera.camera.zoom` and friends (for snap-radius math + worldToScreen)
 *   - `invalidateOverlay()` (a no-op spy)
 *
 * Everything else (document, selection, doc, modifiers, playheadTime,
 * activeAnimationId, viewport size) is filled with neutral defaults.
 */

import { describe, expect, it, vi } from 'vitest';
import { KnifeTool } from '../tools/KnifeTool.js';
import type {
  ToolContext,
  ViewportKeyEvent,
  ViewportPointerEvent,
} from '../tools/Tool.js';

interface MockCamera {
  x: number;
  y: number;
  zoom: number;
  viewportWidth: number;
  viewportHeight: number;
}

function makeCtx(over: Partial<MockCamera> = {}): {
  ctx: ToolContext;
  invalidate: ReturnType<typeof vi.fn>;
} {
  const camera: MockCamera = {
    x: 0,
    y: 0,
    zoom: 1,
    viewportWidth: 800,
    viewportHeight: 600,
    ...over,
  };
  const invalidate = vi.fn();
  const ctx = {
    document: {} as ToolContext['document'],
    selection: {} as ToolContext['selection'],
    camera: { camera } as unknown as ToolContext['camera'],
    viewport: { width: 800, height: 600, dpr: 1 },
    modifiers: { shift: false, alt: false, meta: false, ctrl: false },
    doc: {} as ToolContext['doc'],
    playheadTime: 0,
    activeAnimationId: null,
    invalidateOverlay: invalidate,
  } as unknown as ToolContext;
  return { ctx, invalidate };
}

function pointer(
  worldX: number,
  worldY: number,
  button = 0,
): ViewportPointerEvent {
  return {
    pointerId: 1,
    screenX: 0,
    screenY: 0,
    worldX,
    worldY,
    pointerType: 'mouse',
    buttons: button === 0 ? 1 : 0,
    button,
    modifiers: { shift: false, alt: false, meta: false, ctrl: false },
    deltaX: 0,
    deltaY: 0,
    pressure: 0,
  };
}

function key(name: string): ViewportKeyEvent {
  return {
    key: name,
    code: name,
    modifiers: { shift: false, alt: false, meta: false, ctrl: false },
    repeat: false,
  };
}

describe('KnifeTool', () => {
  it('emits onClose with the full outline after three clicks + Enter', () => {
    const onClose = vi.fn();
    const tool = new KnifeTool({ onClose });
    const { ctx } = makeCtx();

    tool.onPointerDown(pointer(0, 0), ctx);
    tool.onPointerDown(pointer(100, 0), ctx);
    tool.onPointerDown(pointer(50, 50), ctx);
    tool.onKeyDown(key('Enter'), ctx);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith([0, 0, 100, 0, 50, 50]);
  });

  it('Escape clears state and fires onCancel', () => {
    const onClose = vi.fn();
    const onCancel = vi.fn();
    const tool = new KnifeTool({ onClose, onCancel });
    const { ctx } = makeCtx();

    tool.onPointerDown(pointer(5, 5), ctx);
    tool.onPointerDown(pointer(15, 5), ctx);
    tool.onKeyDown(key('Escape'), ctx);

    expect(onClose).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);

    // After Escape, the next Enter must do nothing (state was cleared).
    tool.onKeyDown(key('Enter'), ctx);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Enter with fewer than 3 vertices is a no-op', () => {
    const onClose = vi.fn();
    const tool = new KnifeTool({ onClose });
    const { ctx } = makeCtx();

    tool.onPointerDown(pointer(0, 0), ctx);
    tool.onPointerDown(pointer(10, 10), ctx);
    tool.onKeyDown(key('Enter'), ctx);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('clicking near the first vertex closes the polygon (snap radius)', () => {
    // zoom=1 → world-space snap radius is 10. A 4th click at (1,1) is
    // within 10 units of the first vertex (0,0) → close gesture, NOT a
    // new vertex. Outline must contain exactly 3 points.
    const onClose = vi.fn();
    const tool = new KnifeTool({ onClose });
    const { ctx } = makeCtx({ zoom: 1 });

    tool.onPointerDown(pointer(0, 0), ctx);
    tool.onPointerDown(pointer(100, 0), ctx);
    tool.onPointerDown(pointer(50, 50), ctx);
    tool.onPointerDown(pointer(1, 1), ctx);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith([0, 0, 100, 0, 50, 50]);
  });

  it('snap-close radius scales with zoom', () => {
    // At zoom=10 the world-space snap radius shrinks to 1. A click at
    // (5,0) is no longer within snap distance of (0,0) → it appends a
    // new vertex instead of closing.
    const onClose = vi.fn();
    const tool = new KnifeTool({ onClose });
    const { ctx } = makeCtx({ zoom: 10 });

    tool.onPointerDown(pointer(0, 0), ctx);
    tool.onPointerDown(pointer(100, 0), ctx);
    tool.onPointerDown(pointer(50, 50), ctx);
    tool.onPointerDown(pointer(5, 0), ctx);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('right-click is ignored (button !== 0)', () => {
    const onClose = vi.fn();
    const tool = new KnifeTool({ onClose });
    const { ctx } = makeCtx();

    tool.onPointerDown(pointer(0, 0, 2), ctx);
    tool.onPointerDown(pointer(100, 0, 2), ctx);
    tool.onPointerDown(pointer(50, 50, 2), ctx);
    tool.onKeyDown(key('Enter'), ctx);

    expect(onClose).not.toHaveBeenCalled();
  });

  it('deactivate silently clears state without firing onClose', () => {
    const onClose = vi.fn();
    const onCancel = vi.fn();
    const tool = new KnifeTool({ onClose, onCancel });
    const { ctx } = makeCtx();

    tool.onPointerDown(pointer(0, 0), ctx);
    tool.onPointerDown(pointer(10, 0), ctx);
    tool.deactivate(ctx);

    expect(onClose).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();

    // Enter after deactivate must also do nothing.
    tool.onKeyDown(key('Enter'), ctx);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('onPointerMove invalidates the overlay', () => {
    const tool = new KnifeTool();
    const { ctx, invalidate } = makeCtx();

    tool.onPointerMove(pointer(12, 34), ctx);
    expect(invalidate).toHaveBeenCalled();
  });

  it('renderOverlay returns a truthy ReactNode after at least one click', () => {
    const tool = new KnifeTool();
    const { ctx } = makeCtx();

    expect(tool.renderOverlay(ctx)).toBeNull();

    tool.onPointerDown(pointer(0, 0), ctx);
    const node = tool.renderOverlay(ctx);
    expect(node).toBeTruthy();
  });

  it('onClose can be wired post-construction', () => {
    const tool = new KnifeTool();
    const onClose = vi.fn();
    tool.onClose = onClose;
    const { ctx } = makeCtx();

    tool.onPointerDown(pointer(0, 0), ctx);
    tool.onPointerDown(pointer(10, 0), ctx);
    tool.onPointerDown(pointer(5, 5), ctx);
    tool.onKeyDown(key('Enter'), ctx);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('exposes the expected id and cursor', () => {
    const tool = new KnifeTool();
    expect(tool.id).toBe('knife');
    expect(tool.cursor).toBe('crosshair');
  });
});
