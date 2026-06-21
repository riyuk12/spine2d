/**
 * Budget tracking — compares produced artifact sizes against the
 * per-format budgets defined in PLAN.md §0.
 *
 * | Artifact | Budget |
 * |----------|--------|
 * | Runtime bundle (gz) | < 30 KB |
 * | Scene file (.s2d) | < 500 KB |
 * | Atlas (.ktx2) | < 2 MB |
 * | Total                  | < 3 MB |
 *
 * Budgets are soft — over-budget artifacts produce a warning, not an
 * error. The CLI surfaces them and the editor UI flags them red.
 */

import type {
  BudgetEntry,
  BudgetReport,
  BudgetTarget,
  ExportArtifact,
} from './types.js';

const KB = 1024;
const MB = 1024 * 1024;

export const DEFAULT_BUDGETS: BudgetTarget[] = [
  { name: 'scene', pattern: /\.s2d$/i, maxBytes: 500 * KB },
  { name: 'atlas', pattern: /\.ktx2$/i, maxBytes: 2 * MB },
  { name: 'png-frame', pattern: /\.png$/i, maxBytes: 1 * MB },
  { name: 'video', pattern: /\.(mp4|webm|gif)$/i, maxBytes: 5 * MB },
  { name: 'html', pattern: /\.html$/i, maxBytes: 100 * KB },
];

export const DEFAULT_TOTAL_BUDGET = 3 * MB;

/**
 * Build a `BudgetReport` for a set of artifacts.
 *
 * Each artifact is matched against the first regex in `budgets`. Unmatched
 * artifacts produce a warning but still contribute to `totalBytes`.
 */
export function computeBudgetReport(
  artifacts: readonly ExportArtifact[],
  budgets: readonly BudgetTarget[] = DEFAULT_BUDGETS,
  totalMaxBytes = DEFAULT_TOTAL_BUDGET,
): BudgetReport {
  const entries: BudgetEntry[] = [];
  const warnings: string[] = [];
  let totalBytes = 0;

  for (const a of artifacts) {
    totalBytes += a.sizeBytes;
    const match = budgets.find((b) => b.pattern.test(a.name));
    if (!match) {
      warnings.push(`artifact "${a.name}" has no budget rule (size=${a.sizeBytes}B)`);
      continue;
    }
    const overBy = a.sizeBytes - match.maxBytes;
    entries.push({
      artifactName: a.name,
      targetName: match.name,
      actualBytes: a.sizeBytes,
      maxBytes: match.maxBytes,
      overBy,
      ok: overBy <= 0,
    });
    if (overBy > 0) {
      warnings.push(
        `${a.name} exceeds budget "${match.name}" by ${overBy}B ` +
          `(${a.sizeBytes} > ${match.maxBytes})`,
      );
    }
  }

  const totalOk = totalBytes <= totalMaxBytes;
  if (!totalOk) {
    warnings.push(
      `total size ${totalBytes}B exceeds budget ${totalMaxBytes}B by ${totalBytes - totalMaxBytes}B`,
    );
  }

  return {
    entries,
    totalBytes,
    totalMaxBytes,
    totalOk,
    warnings,
  };
}

/** Format a budget report as plain text suitable for stdout. */
export function formatBudgetReport(r: BudgetReport): string {
  const lines: string[] = [];
  lines.push('Budget report:');
  for (const e of r.entries) {
    const ok = e.ok ? 'OK  ' : 'OVER';
    lines.push(
      `  [${ok}] ${e.artifactName}  ${e.actualBytes}B / ${e.maxBytes}B (target=${e.targetName})`,
    );
  }
  lines.push(
    `  total: ${r.totalBytes}B / ${r.totalMaxBytes}B ${r.totalOk ? '[OK]' : '[OVER]'}`,
  );
  for (const w of r.warnings) lines.push(`  WARN: ${w}`);
  return lines.join('\n');
}
