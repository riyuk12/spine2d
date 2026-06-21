/**
 * Budget report — flags oversized artifacts.
 */

import { describe, it, expect } from 'vitest';
import { computeBudgetReport, formatBudgetReport, DEFAULT_BUDGETS } from '../budget.js';
import type { ExportArtifact } from '../types.js';

describe('computeBudgetReport', () => {
  it('marks an oversized scene artifact as over-budget', () => {
    const huge = new Uint8Array(600 * 1024); // 600 KB > 500 KB scene budget
    const artifact: ExportArtifact = {
      name: 'scene.s2d',
      mimeType: 'application/octet-stream',
      data: huge,
      sizeBytes: huge.byteLength,
    };
    const r = computeBudgetReport([artifact]);
    expect(r.entries.length).toBe(1);
    expect(r.entries[0]!.ok).toBe(false);
    expect(r.entries[0]!.overBy).toBeGreaterThan(0);
    expect(r.warnings.some((w) => w.includes('exceeds budget'))).toBe(true);
  });

  it('passes a small scene through within budget', () => {
    const small = new Uint8Array(1024);
    const artifact: ExportArtifact = {
      name: 'scene.s2d',
      mimeType: 'application/octet-stream',
      data: small,
      sizeBytes: small.byteLength,
    };
    const r = computeBudgetReport([artifact]);
    expect(r.entries[0]!.ok).toBe(true);
    expect(r.totalOk).toBe(true);
  });

  it('warns when an artifact has no matching budget rule', () => {
    const odd: ExportArtifact = {
      name: 'mystery.bin',
      mimeType: 'application/octet-stream',
      data: new Uint8Array(10),
      sizeBytes: 10,
    };
    const r = computeBudgetReport([odd]);
    expect(r.warnings.some((w) => w.includes('no budget rule'))).toBe(true);
  });

  it('formats a human-readable report', () => {
    const a: ExportArtifact = {
      name: 'scene.s2d',
      mimeType: 'application/octet-stream',
      data: new Uint8Array(1024),
      sizeBytes: 1024,
    };
    const r = computeBudgetReport([a]);
    const text = formatBudgetReport(r);
    expect(text).toContain('Budget report');
    expect(text).toContain('scene.s2d');
  });

  it('default budget list covers scene + atlas + video + html', () => {
    const names = DEFAULT_BUDGETS.map((b) => b.name);
    expect(names).toContain('scene');
    expect(names).toContain('atlas');
    expect(names).toContain('video');
    expect(names).toContain('html');
  });
});
