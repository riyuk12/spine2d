#!/usr/bin/env node
/**
 * Perf gate CLI. Compares a current bench-result JSON to a baseline JSON
 * and exits non-zero if any tracked metric regresses by more than the
 * configured tolerance (default 5%).
 *
 * Usage:
 *   s2d-perf-gate --baseline baselines/desktop-chrome.json --current current.json
 *   s2d-perf-gate --baseline ... --current ... --tolerance 0.05
 *
 * The current and baseline files are arrays of `BenchResult` summaries
 * (one per scene rung × device), keyed by `${deviceId}:${sceneName}`.
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

interface MetricBag {
  p50: number;
  p95: number;
  p99: number;
  avg: number;
}

interface ResultEntry {
  sceneName: string;
  deviceId?: string;
  fps: { avg: number; min: number; max: number };
  cpuMs: MetricBag;
  gpuMs: MetricBag;
  totalMs: MetricBag;
  gcPauses?: number;
}

type Result = ResultEntry | ResultEntry[];

interface GateOptions {
  baseline: string;
  current: string;
  tolerance: number; // 0.05 = 5%
  json?: boolean;
}

function parseArgs(argv: string[]): GateOptions {
  const opts: Partial<GateOptions> = { tolerance: 0.05 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = argv[i + 1];
    switch (a) {
      case '--baseline':
        if (next !== undefined) opts.baseline = next;
        i++;
        break;
      case '--current':
        if (next !== undefined) opts.current = next;
        i++;
        break;
      case '--tolerance':
        opts.tolerance = Number(next);
        i++;
        break;
      case '--json':
        opts.json = true;
        break;
      case '-h':
      case '--help':
        printHelp();
        process.exit(0);
    }
  }
  if (!opts.baseline || !opts.current) {
    printHelp();
    process.exit(2);
  }
  return opts as GateOptions;
}

function printHelp(): void {
  process.stdout.write(
    [
      'Usage: s2d-perf-gate --baseline <file.json> --current <file.json> [--tolerance 0.05] [--json]',
      '',
      'Exits 0 when current >= baseline (within tolerance) for every tracked metric.',
      'Exits 1 when any metric regresses by more than the tolerance.',
      'Exits 2 on argument/IO errors.',
      '',
    ].join('\n'),
  );
}

function readJson<T>(path: string): T {
  const full = resolve(path);
  if (!existsSync(full)) {
    process.stderr.write(`perf-gate: file not found: ${full}\n`);
    process.exit(2);
  }
  try {
    return JSON.parse(readFileSync(full, 'utf-8')) as T;
  } catch (err) {
    process.stderr.write(`perf-gate: failed to parse ${full}: ${(err as Error).message}\n`);
    process.exit(2);
  }
}

function normalize(input: Result): ResultEntry[] {
  return Array.isArray(input) ? input : [input];
}

function keyOf(r: ResultEntry): string {
  return `${r.deviceId ?? 'any'}::${r.sceneName}`;
}

interface Regression {
  key: string;
  metric: string;
  baseline: number;
  current: number;
  deltaPct: number;
  tolerance: number;
}

/**
 * For each tracked metric: a smaller value is better (latency); for `fps`
 * a larger value is better. The gate flags whenever the *worse* direction
 * exceeds the tolerance.
 */
function compareOne(
  base: ResultEntry,
  cur: ResultEntry,
  tolerance: number,
): Regression[] {
  const out: Regression[] = [];
  const k = keyOf(cur);

  const lowerIsBetter: Array<[string, number, number]> = [
    ['cpuMs.p50', base.cpuMs.p50, cur.cpuMs.p50],
    ['cpuMs.p95', base.cpuMs.p95, cur.cpuMs.p95],
    ['cpuMs.p99', base.cpuMs.p99, cur.cpuMs.p99],
    ['gpuMs.p50', base.gpuMs.p50, cur.gpuMs.p50],
    ['gpuMs.p95', base.gpuMs.p95, cur.gpuMs.p95],
    ['gpuMs.p99', base.gpuMs.p99, cur.gpuMs.p99],
    ['totalMs.p50', base.totalMs.p50, cur.totalMs.p50],
    ['totalMs.p95', base.totalMs.p95, cur.totalMs.p95],
    ['totalMs.p99', base.totalMs.p99, cur.totalMs.p99],
  ];

  for (const [metric, b, c] of lowerIsBetter) {
    if (b <= 0) continue;
    const delta = (c - b) / b;
    if (delta > tolerance) {
      out.push({ key: k, metric, baseline: b, current: c, deltaPct: delta, tolerance });
    }
  }

  // fps: higher is better.
  for (const sub of ['avg', 'min'] as const) {
    const b = base.fps[sub];
    const c = cur.fps[sub];
    if (b <= 0) continue;
    const delta = (b - c) / b; // positive = worse
    if (delta > tolerance) {
      out.push({
        key: k,
        metric: `fps.${sub}`,
        baseline: b,
        current: c,
        deltaPct: delta,
        tolerance,
      });
    }
  }

  return out;
}

export interface GateReport {
  ok: boolean;
  tolerance: number;
  comparisons: number;
  regressions: Regression[];
  missingInCurrent: string[];
  missingInBaseline: string[];
}

export function gate(
  baseline: Result,
  current: Result,
  tolerance: number,
): GateReport {
  const baseArr = normalize(baseline);
  const curArr = normalize(current);
  const baseMap = new Map(baseArr.map((r) => [keyOf(r), r] as const));
  const curMap = new Map(curArr.map((r) => [keyOf(r), r] as const));

  const regressions: Regression[] = [];
  let comparisons = 0;

  for (const [k, cur] of curMap) {
    const base = baseMap.get(k);
    if (!base) continue;
    comparisons++;
    regressions.push(...compareOne(base, cur, tolerance));
  }

  const missingInCurrent = [...baseMap.keys()].filter((k) => !curMap.has(k));
  const missingInBaseline = [...curMap.keys()].filter((k) => !baseMap.has(k));

  return {
    ok: regressions.length === 0 && missingInCurrent.length === 0,
    tolerance,
    comparisons,
    regressions,
    missingInCurrent,
    missingInBaseline,
  };
}

function fmtPct(p: number): string {
  return `${(p * 100).toFixed(2)}%`;
}

function renderHuman(report: GateReport): string {
  const lines: string[] = [];
  lines.push(`perf-gate: ${report.comparisons} comparison(s), tolerance ${fmtPct(report.tolerance)}`);
  if (report.missingInCurrent.length > 0) {
    lines.push(`  ! missing in current: ${report.missingInCurrent.join(', ')}`);
  }
  if (report.missingInBaseline.length > 0) {
    lines.push(`  + new in current (no baseline): ${report.missingInBaseline.join(', ')}`);
  }
  for (const r of report.regressions) {
    lines.push(
      `  REGRESSION ${r.key} ${r.metric}: ${r.baseline.toFixed(3)} -> ${r.current.toFixed(3)} (${fmtPct(r.deltaPct)} worse)`,
    );
  }
  lines.push(report.ok ? 'perf-gate: PASS' : 'perf-gate: FAIL');
  return lines.join('\n');
}

export function main(argv = process.argv.slice(2)): number {
  const opts = parseArgs(argv);
  const baseline = readJson<Result>(opts.baseline);
  const current = readJson<Result>(opts.current);
  const report = gate(baseline, current, opts.tolerance);

  if (opts.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(`${renderHuman(report)}\n`);
  }
  return report.ok ? 0 : 1;
}

// Run as CLI when invoked directly.
const isDirectInvocation =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  (process.argv[1].endsWith('perf-gate.js') || process.argv[1].endsWith('s2d-perf-gate'));

if (isDirectInvocation) {
  process.exit(main());
}
