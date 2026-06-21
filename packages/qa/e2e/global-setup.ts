/**
 * Playwright global setup — runs once before any test.
 *
 * Generates the deterministic PNG fixtures so the import/visual specs have
 * stable input data regardless of who/where the suite runs.
 */
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export default async function globalSetup(): Promise<void> {
  const script = resolve(here, 'fixtures', 'generate.mjs');
  execFileSync(process.execPath, [script], { stdio: 'inherit' });
}
