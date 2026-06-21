#!/usr/bin/env node
/**
 * s2d-export — CLI front-end for `@s2d/export`.
 *
 * Usage:
 *   s2d-export <project.s2dproj> --target s2d,mp4 --preset mobile --out ./dist
 *
 * Flags:
 *   --target <list>   Comma-separated list of formats (s2d|mp4|webm|gif|png-sequence|html)
 *   --preset <name>   mobile | desktop | maximum
 *   --out <dir>       Output directory (default: ./dist)
 *   --fps <n>         Override frames-per-second
 *   --no-ik           Skip IK→FK bake
 *   --no-dedupe       Skip dedupe stage
 *   --no-reindex      Skip reindex stage
 *   --no-quantize     Skip keyframe quantization
 *
 * Exits 0 on success (even if budget warnings fire), 1 on hard failures
 * (read error, scene validation error, write error).
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';

import { runExport } from '../src/pipeline.js';
import { formatBudgetReport } from '../src/budget.js';
import type { ExportFormat, ExportOptions, ExportTarget } from '../src/types.js';

interface ParsedArgs {
  positional: string[];
  flags: Map<string, string | true>;
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  const positional: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) {
      const name = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags.set(name, next);
        i++;
      } else {
        flags.set(name, true);
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function usage(): never {
  process.stderr.write(
    [
      'usage: s2d-export <project.s2dproj> [flags]',
      '',
      '  --target <list>   formats (comma-separated): s2d,mp4,webm,gif,png-sequence,html',
      '  --preset <name>   mobile | desktop | maximum',
      '  --out <dir>       output directory (default ./dist)',
      '  --fps <n>         frames-per-second override',
      '  --no-ik           skip IK->FK bake',
      '  --no-dedupe       skip dedupe stage',
      '  --no-reindex      skip reindex stage',
      '  --no-quantize     skip keyframe quantization',
      '',
    ].join('\n'),
  );
  process.exit(2);
}

function parseTargets(spec: string): ExportTarget[] {
  return spec.split(',').map((s) => {
    const f = s.trim() as ExportFormat;
    return { format: f };
  });
}

async function main(): Promise<void> {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  if (positional.length === 0) usage();

  const projectPath = resolve(positional[0]!);
  const outDir = resolve(String(flags.get('out') ?? './dist'));
  const targetSpec = String(flags.get('target') ?? 's2d');
  const presetSpec = flags.get('preset');
  const fpsSpec = flags.get('fps');

  const ext = extname(projectPath).toLowerCase();
  if (ext !== '.s2dproj' && ext !== '.json') {
    process.stderr.write(`error: unsupported project extension "${ext}"\n`);
    process.exit(2);
  }

  process.stdout.write(`[s2d-export] reading ${projectPath}\n`);
  let docJson: unknown;
  try {
    docJson = JSON.parse(readFileSync(projectPath, 'utf8'));
  } catch (e) {
    process.stderr.write(`error: failed to read project: ${(e as Error).message}\n`);
    process.exit(1);
  }

  const options: ExportOptions = {
    targets: parseTargets(targetSpec),
    onProgress: (step, ratio) => {
      const pct = Math.round(ratio * 100);
      process.stdout.write(`[s2d-export] ${pct.toString().padStart(3)}%  ${step}\n`);
    },
  };
  if (typeof presetSpec === 'string') {
    options.preset = presetSpec as NonNullable<ExportOptions['preset']>;
  }
  if (typeof fpsSpec === 'string') {
    options.fps = Number(fpsSpec);
  }
  if (flags.get('no-ik') === true) options.resolveIK = false;
  if (flags.get('no-dedupe') === true) options.dedupe = false;
  if (flags.get('no-reindex') === true) options.reindex = false;
  if (flags.get('no-quantize') === true) options.quantizeAnimations = false;

  let report;
  try {
    report = await runExport(docJson as Parameters<typeof runExport>[0], options);
  } catch (e) {
    process.stderr.write(`error: export pipeline failed: ${(e as Error).message}\n`);
    process.exit(1);
  }

  // Write artifacts to disk.
  mkdirSync(outDir, { recursive: true });
  for (const a of report.artifacts) {
    const outPath = join(outDir, a.name);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, a.data);
    process.stdout.write(`[s2d-export] wrote ${a.name} (${a.sizeBytes} B)\n`);
  }

  // Print warnings and budget report.
  if (report.warnings.length > 0) {
    process.stdout.write('[s2d-export] warnings:\n');
    for (const w of report.warnings) process.stdout.write(`  - ${w}\n`);
  }
  process.stdout.write(`${formatBudgetReport(report.budgetReport)}\n`);

  // Non-zero only on hard failure (no artifacts).
  if (report.artifacts.length === 0) {
    process.stderr.write('error: no artifacts produced\n');
    process.exit(1);
  }
  process.exit(0);
}

main().catch((e: unknown) => {
  process.stderr.write(`fatal: ${(e as Error).message}\n`);
  process.exit(1);
});
