import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from '../event-emitter.js';

interface E extends Record<string, unknown> {
  ping: number;
  pong: { v: string };
}

describe('EventEmitter', () => {
  it('dispatches typed payloads to listeners', () => {
    const ee = new EventEmitter<E>();
    const cb = vi.fn();
    ee.on('ping', cb);
    ee.emit('ping', 42);
    expect(cb).toHaveBeenCalledWith(42);
  });

  it('supports multiple listeners and off() removes only one', () => {
    const ee = new EventEmitter<E>();
    const a = vi.fn();
    const b = vi.fn();
    ee.on('ping', a);
    ee.on('ping', b);
    ee.off('ping', a);
    ee.emit('ping', 1);
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledWith(1);
  });

  it('emit with no listeners is a no-op', () => {
    const ee = new EventEmitter<E>();
    expect(() => ee.emit('pong', { v: 'x' })).not.toThrow();
  });

  it('clear() removes everything', () => {
    const ee = new EventEmitter<E>();
    const cb = vi.fn();
    ee.on('ping', cb);
    ee.clear();
    ee.emit('ping', 1);
    expect(cb).not.toHaveBeenCalled();
  });

  it('snapshot semantics: handler may off itself mid-dispatch', () => {
    const ee = new EventEmitter<E>();
    const calls: number[] = [];
    const self = (v: number) => {
      calls.push(v);
      ee.off('ping', self);
    };
    ee.on('ping', self);
    ee.emit('ping', 1);
    ee.emit('ping', 2);
    expect(calls).toEqual([1]);
  });
});
