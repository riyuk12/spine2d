import { readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Resolve the path to the monorepo's `fixtures/` directory. The lookup
 * walks upward from the calling module until it finds a directory
 * containing `pnpm-workspace.yaml`.
 */
export function fixturesRoot(startDir?: string): string {
  // Resolve a sensible starting point that works in both ESM and bundled output.
  const start =
    startDir ??
    (typeof import.meta !== 'undefined' && import.meta.url
      ? dirname(fileURLToPath(import.meta.url))
      : process.cwd());

  let cur = resolve(start);
  for (let i = 0; i < 10; i++) {
    if (existsSync(join(cur, 'pnpm-workspace.yaml'))) {
      return join(cur, 'fixtures');
    }
    const next = dirname(cur);
    if (next === cur) break;
    cur = next;
  }
  // Fallback to env override or process.cwd()/fixtures.
  return process.env.S2D_FIXTURES_DIR ?? join(process.cwd(), 'fixtures');
}

export interface FixtureRef {
  name: string;
  path: string;
  size: number;
}

export async function listFixtures(): Promise<FixtureRef[]> {
  const root = fixturesRoot();
  if (!existsSync(root)) return [];
  const entries = await readdir(root);
  const out: FixtureRef[] = [];
  for (const name of entries) {
    if (name.startsWith('.') || name === 'README.md') continue;
    const path = join(root, name);
    const s = await stat(path);
    if (s.isFile()) out.push({ name, path, size: s.size });
  }
  return out;
}

/** Load a fixture by filename (e.g. `simple-character.s2d`) into a Buffer. */
export async function loadFixture(name: string): Promise<Buffer> {
  const path = fixturePath(name);
  if (!existsSync(path)) {
    throw new Error(
      `Fixture not found: ${name} at ${path}\n` +
        `See fixtures/README.md for the expected fixture set.`,
    );
  }
  return readFile(path);
}

export function fixturePath(name: string): string {
  return join(fixturesRoot(), name);
}

/**
 * Load a fixture as a typed ArrayBuffer (handy for FlatBuffers reader).
 */
export async function loadFixtureArrayBuffer(name: string): Promise<ArrayBuffer> {
  const buf = await loadFixture(name);
  // Node Buffer's underlying buffer can be ArrayBuffer or SharedArrayBuffer; copy
  // into a fresh ArrayBuffer to keep the public type stable.
  const out = new ArrayBuffer(buf.byteLength);
  new Uint8Array(out).set(buf);
  return out;
}

/**
 * JSON-loader convenience for `.json` fixtures (e.g. `.s2dproj` files).
 */
export async function loadFixtureJson<T = unknown>(name: string): Promise<T> {
  const buf = await loadFixture(name);
  return JSON.parse(buf.toString('utf-8')) as T;
}
