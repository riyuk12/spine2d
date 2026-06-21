/**
 * Authoring-scene version migrations.
 *
 * Editors save the AuthoringScene as JSON (`.s2dproj`); over time the shape
 * evolves. Each migration is a function `(v_n → v_{n+1})` registered into a
 * chain. `migrate()` finds the path from the current `header.version` up to
 * `targetVersion` and applies each step in order.
 *
 * The migration framework operates on plain JS objects (`unknown`) because
 * the older versions don't satisfy the current TypeScript interfaces. The
 * final step returns a value that callers should assert into AuthoringScene
 * after re-validating.
 */

import { CURRENT_AUTHORING_VERSION } from './types.js';

export type SceneMigrator = (scene: any) => any;

interface MigrationEntry {
  from: number;
  to: number;
  transform: SceneMigrator;
}

const REGISTRY: MigrationEntry[] = [];

/**
 * Register a migration from `from → to` (must be `to === from + 1`).
 *
 * Throws if a duplicate transition is registered.
 */
export function registerMigration(from: number, to: number, transform: SceneMigrator): void {
  if (to !== from + 1) {
    throw new Error(`migrations must be sequential: got ${from} → ${to}`);
  }
  if (REGISTRY.some((m) => m.from === from)) {
    throw new Error(`duplicate migration registered for version ${from}`);
  }
  REGISTRY.push({ from, to, transform });
}

/** Clear all migrations (test-only). */
export function _resetMigrations(): void {
  REGISTRY.length = 0;
}

/** Inspect the registered chain (test-only). */
export function _listMigrations(): readonly MigrationEntry[] {
  return REGISTRY.slice().sort((a, b) => a.from - b.from);
}

/**
 * Apply all migrations needed to bring `scene` up to `targetVersion`
 * (defaults to the package's current version).
 */
export function migrate(scene: any, targetVersion: number = CURRENT_AUTHORING_VERSION): any {
  if (!scene || typeof scene !== 'object' || !scene.header) {
    throw new Error('migrate: scene missing `header` field');
  }
  let current = scene.header.version as number;
  let value = scene;

  while (current < targetVersion) {
    const step = REGISTRY.find((m) => m.from === current);
    if (!step) {
      throw new Error(
        `no migration registered from v${current} (target v${targetVersion}); ` +
          `available: ${REGISTRY.map((m) => `${m.from}→${m.to}`).join(', ') || '(none)'}`,
      );
    }
    value = step.transform(value);
    if (!value || !value.header || value.header.version !== step.to) {
      // Be defensive: stamp version if the migrator forgot.
      value = { ...value, header: { ...(value?.header ?? {}), version: step.to } };
    }
    current = step.to;
  }

  return value;
}

// ── Built-in migrations ───────────────────────────────────────────────────
//
// v1 → v2: `slot.color` changed from a packed uint32 (0xAABBGGRR) to a
// structured `{ r, g, b, a }` object. The canvas field also gained a default.

registerMigration(1, 2, (scene: any) => {
  const slots = (scene.slots ?? []).map((slot: any) => {
    if (typeof slot.color === 'number') {
      const packed = slot.color >>> 0;
      const r = (packed & 0xff) / 255;
      const g = ((packed >>> 8) & 0xff) / 255;
      const b = ((packed >>> 16) & 0xff) / 255;
      const a = ((packed >>> 24) & 0xff) / 255;
      return { ...slot, color: { r, g, b, a } };
    }
    return slot;
  });

  return {
    ...scene,
    header: { ...scene.header, version: 2 },
    slots,
    canvas: scene.canvas ?? { width: 1920, height: 1080 },
  };
});
