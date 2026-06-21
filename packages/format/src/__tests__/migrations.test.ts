import { describe, expect, it } from 'vitest';
import { migrate, _listMigrations } from '../migrations.js';

describe('migrations', () => {
  it('registers the built-in v1 → v2 migration', () => {
    const list = _listMigrations();
    expect(list.length).toBeGreaterThanOrEqual(1);
    expect(list.some((m) => m.from === 1 && m.to === 2)).toBe(true);
  });

  it('converts packed uint32 color to {r,g,b,a} object', () => {
    const v1Scene = {
      header: { version: 1, flags: 0 },
      slots: [
        // 0xAABBGGRR with R=255, G=128, B=64, A=255 → 0xff4080ff
        { id: 's1', name: 'body', color: 0xff4080ff, defaultAttachmentId: null, blendMode: 'normal' },
      ],
    };
    const migrated = migrate(v1Scene, 2);
    expect(migrated.header.version).toBe(2);
    expect(migrated.slots[0].color).toEqual({
      r: 1,
      g: 128 / 255,
      b: 64 / 255,
      a: 1,
    });
    expect(migrated.canvas).toEqual({ width: 1920, height: 1080 });
  });

  it('is a no-op when source version already matches target', () => {
    const scene = {
      header: { version: 2, flags: 0 },
      slots: [],
      canvas: { width: 100, height: 100 },
    };
    const out = migrate(scene, 2);
    expect(out).toBe(scene);
  });

  it('throws when no migration path exists', () => {
    expect(() =>
      migrate({ header: { version: 99, flags: 0 } }, 100),
    ).toThrow(/no migration registered from v99/);
  });
});
