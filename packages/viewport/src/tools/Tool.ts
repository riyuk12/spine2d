/**
 * Tool base interface.
 *
 * Tools are mutually exclusive editor modes. They receive normalised pointer
 * / keyboard / wheel events from `Viewport.tsx` along with a `ToolContext`
 * that exposes the document store, selection store, camera and helpers.
 *
 * Tools must dispatch commands through `ctx.document.dispatch` — never
 * mutate the document directly.
 */

import type { ReactNode } from 'react';
import type { DocumentStore, SelectionStore, Document, Id } from '@s2d/document';
import type { CameraController } from '../camera-controller.js';

export type ToolId = 'select' | 'bone' | 'mesh' | 'weight' | 'pose' | 'ik' | 'pan' | 'knife';

export interface ModifierKeys {
  shift: boolean;
  alt: boolean;
  meta: boolean;
  ctrl: boolean;
}

export interface ViewportPointerEvent {
  /** Pointer id from the originating PointerEvent. */
  pointerId: number;
  /** CSS pixel coords relative to the canvas. */
  screenX: number;
  screenY: number;
  /** World coordinates derived from the camera. */
  worldX: number;
  worldY: number;
  /** Pointer type. */
  pointerType: 'mouse' | 'pen' | 'touch';
  /** Bitmask: 1=primary, 2=secondary, 4=middle. */
  buttons: number;
  button: number;
  modifiers: ModifierKeys;
  /** Movement since the previous event in CSS pixels. */
  deltaX: number;
  deltaY: number;
  /** Pressure for stylus / touch. 0..1. */
  pressure: number;
}

export interface ViewportWheelEvent {
  screenX: number;
  screenY: number;
  worldX: number;
  worldY: number;
  deltaX: number;
  deltaY: number;
  modifiers: ModifierKeys;
  /** True if this looks like a trackpad pinch (ctrlKey synthesised). */
  pinch: boolean;
}

export interface ViewportKeyEvent {
  key: string;
  code: string;
  modifiers: ModifierKeys;
  repeat: boolean;
}

export interface ViewportSize {
  width: number;
  height: number;
  /** Device pixel ratio at the time the event was generated. */
  dpr: number;
}

export interface ToolContext {
  document: DocumentStore;
  selection: SelectionStore;
  camera: CameraController;
  viewport: ViewportSize;
  /** Modifier-key state for sub-frame queries (e.g. on render). */
  modifiers: ModifierKeys;
  /** Snapshot of the document at the moment the event was dispatched. */
  doc: Document;
  /** Time of the current animation playhead, in seconds. */
  playheadTime: number;
  /** The animation currently being edited, or null in setup-pose mode. */
  activeAnimationId: Id | null;
  /**
   * Request the viewport repaint the SVG overlay. Tools mutate their own
   * private state between events; calling this nudges React to re-render
   * the overlay. The actual GPU scene re-renders every rAF tick.
   */
  invalidateOverlay: () => void;
}

export interface Tool {
  readonly id: ToolId;
  /** CSS cursor name used when this tool is active and idle. */
  readonly cursor: string;

  activate(ctx: ToolContext): void;
  deactivate(ctx: ToolContext): void;

  onPointerDown(ev: ViewportPointerEvent, ctx: ToolContext): void;
  onPointerMove(ev: ViewportPointerEvent, ctx: ToolContext): void;
  onPointerUp(ev: ViewportPointerEvent, ctx: ToolContext): void;
  onWheel(ev: ViewportWheelEvent, ctx: ToolContext): void;
  onKeyDown(ev: ViewportKeyEvent, ctx: ToolContext): void;
  onKeyUp?(ev: ViewportKeyEvent, ctx: ToolContext): void;

  /** SVG nodes drawn above the canvas while this tool is active. */
  renderOverlay(ctx: ToolContext): ReactNode;
}

/**
 * No-op stub helper — tools subclass / partial-implement, this is the
 * safe baseline so they don't have to define every method.
 */
export abstract class ToolBase implements Tool {
  abstract readonly id: ToolId;
  abstract readonly cursor: string;

  activate(_ctx: ToolContext): void {}
  deactivate(_ctx: ToolContext): void {}
  onPointerDown(_ev: ViewportPointerEvent, _ctx: ToolContext): void {}
  onPointerMove(_ev: ViewportPointerEvent, _ctx: ToolContext): void {}
  onPointerUp(_ev: ViewportPointerEvent, _ctx: ToolContext): void {}
  onWheel(_ev: ViewportWheelEvent, _ctx: ToolContext): void {}
  onKeyDown(_ev: ViewportKeyEvent, _ctx: ToolContext): void {}
  onKeyUp?(_ev: ViewportKeyEvent, _ctx: ToolContext): void {}
  renderOverlay(_ctx: ToolContext): ReactNode {
    return null;
  }
}
