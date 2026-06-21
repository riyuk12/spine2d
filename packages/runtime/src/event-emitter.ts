// Tiny typed pub-sub. Designed to compile to ~200 bytes minified.
// We do not use a Map — the `Record` keyed by string is enough and avoids
// pulling in Map iterator polyfills under aggressive minification targets.

import type { PlayerEvents, PlayerEventHandler, PlayerEventName } from './types.js';

type AnyHandler = (payload: unknown) => void;

export class EventEmitter<E = PlayerEvents> {
  private _l: { [K in keyof E]?: AnyHandler[] } = {};

  on<K extends keyof E & string>(
    event: K,
    handler: (payload: E[K]) => void,
  ): void {
    (this._l[event] ??= []).push(handler as AnyHandler);
  }

  off<K extends keyof E & string>(
    event: K,
    handler: (payload: E[K]) => void,
  ): void {
    const list = this._l[event];
    if (!list) return;
    const i = list.indexOf(handler as AnyHandler);
    if (i >= 0) list.splice(i, 1);
  }

  emit<K extends keyof E & string>(event: K, payload: E[K]): void {
    const list = this._l[event];
    if (!list) return;
    // Snapshot to allow handlers to off() themselves during dispatch.
    for (let i = 0, n = list.length; i < n; i++) list[i]!(payload);
  }

  clear(): void {
    this._l = {};
  }
}

// Re-export the Player-specialised flavour for the canonical case.
export type PlayerEmitter = EventEmitter<PlayerEvents>;
export type { PlayerEventHandler, PlayerEventName };
