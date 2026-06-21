#!/usr/bin/env node
/**
 * s2d-validate — CLI that reads either a `.s2d` binary or a `.s2dproj`
 * (JSON authoring scene), runs the validator, and prints a report.
 *
 * Exits non-zero on validation failure or read error.
 *
 * Usage:
 *   s2d-validate path/to/scene.s2d
 *   s2d-validate path/to/project.s2dproj
 */

import { readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { loadScene, S2DFormatError } from '../src/reader.js';
import { validateScene } from '../src/validator.js';
import { migrate } from '../src/migrations.js';
import { CURRENT_AUTHORING_VERSION, type AuthoringScene } from '../src/types.js';

function usage(): never {
  process.stderr.write('usage: s2d-validate <file.s2d | file.s2dproj>\n');
  process.exit(2);
}

function main(): void {
  const arg = process.argv[2];
  if (!arg) usage();

  const path = resolve(arg);
  const ext = extname(path).toLowerCase();
  let scene: AuthoringScene;

  try {
    if (ext === '.s2d') {
      const buf = readFileSync(path);
      const view = loadScene(new Uint8Array(buf).buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      // Binary form lacks the editor-side richness needed by validateScene.
      // We treat the binary as already-validated at write time and only check
      // the schema version + magic via loadScene; print a lightweight summary.
      process.stdout.write(
        `[binary] version=${view.version} flags=${view.flags} ` +
          `bones=${view.scene.bonesLength()} meshes=${view.scene.meshesLength()} ` +
          `animations=${view.scene.animationsLength()}\n`,
      );
      process.exit(0);
    }
    if (ext === '.s2dproj' || ext === '.json') {
      const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
      const migrated = migrate(raw, CURRENT_AUTHORING_VERSION) as AuthoringScene;
      scene = rehydrateTypedArrays(migrated);
    } else {
      process.stderr.write(`error: unsupported extension "${ext}"\n`);
      process.exit(2);
    }
  } catch (e) {
    if (e instanceof S2DFormatError) {
      process.stderr.write(`format error: ${e.message}\n`);
    } else {
      process.stderr.write(`error: ${(e as Error).message}\n`);
    }
    process.exit(1);
  }

  const result = validateScene(scene);
  for (const issue of result.issues) {
    const tag = issue.severity === 'error' ? 'ERROR' : 'WARN ';
    const where = issue.path ? ` @ ${issue.path}` : '';
    process.stdout.write(`${tag} [${issue.code}]${where}: ${issue.message}\n`);
  }
  process.stdout.write(
    `${result.ok ? 'OK' : 'FAIL'}: ${result.issues.length} issue(s)\n`,
  );
  process.exit(result.ok ? 0 : 1);
}

/**
 * JSON.parse turns Float32Array / Uint16Array into plain {0,1,2,...} objects.
 * The .s2dproj save path should write typed arrays as base64 — but for the
 * generic JSON shape we accept here we lift `vertices`, `indices`, `weights`
 * back into typed arrays.
 */
function rehydrateTypedArrays(scene: AuthoringScene): AuthoringScene {
  for (const mesh of scene.meshes) {
    if (!(mesh.vertices instanceof Float32Array)) {
      mesh.vertices = new Float32Array(mesh.vertices as ArrayLike<number>);
    }
    if (!(mesh.indices instanceof Uint16Array)) {
      mesh.indices = new Uint16Array(mesh.indices as ArrayLike<number>);
    }
    if (mesh.weights && !(mesh.weights instanceof Uint8Array)) {
      mesh.weights = new Uint8Array(mesh.weights as ArrayLike<number>);
    }
  }
  return scene;
}

main();
