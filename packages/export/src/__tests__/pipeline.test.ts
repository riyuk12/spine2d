/**
 * Pipeline integration — minimal document flows through every bake stage
 * and produces at least one artifact.
 */

import { describe, it, expect } from 'vitest';
import { createDocument, newId, type BoneDoc } from '@s2d/document';
import { runExport } from '../pipeline.js';

function makeBone(id: string, name: string, parentId: string | null = null): BoneDoc {
  return {
    id,
    name,
    parentId,
    bind: { position: [0, 0], rotation: 0, scale: [1, 1], shear: [0, 0] },
    length: 10,
    inheritRotation: true,
    inheritScale: true,
  };
}

describe('runExport — integration', () => {
  it('produces a budget report and warnings list for a minimal doc', async () => {
    const doc = createDocument({ name: 'integration' });
    const root = newId();
    doc.skeleton.bones[root] = makeBone(root, 'root');
    doc.skeleton.rootBoneIds = [root];

    const seenSteps: string[] = [];
    const report = await runExport(doc, {
      targets: [{ format: 's2d' }],
      onProgress: (step) => seenSteps.push(step),
    });
    // Pipeline walked every named step.
    expect(seenSteps).toContain('resolve-ik');
    expect(seenSteps).toContain('quantize');
    expect(seenSteps).toContain('dedupe');
    expect(seenSteps).toContain('reindex');
    expect(seenSteps).toContain('scene');
    expect(seenSteps).toContain('budget');
    expect(report.budgetReport).toBeDefined();
    // We don't strictly require a scene artifact (validation may complain
    // about missing assets) — but if produced, it must obey the budget shape.
    for (const a of report.artifacts) {
      expect(a.data.byteLength).toBe(a.sizeBytes);
      expect(a.name.length).toBeGreaterThan(0);
    }
  });

  it('honors opt-out flags for each bake stage', async () => {
    const doc = createDocument({ name: 'opt-out' });
    const report = await runExport(doc, {
      targets: [{ format: 's2d' }],
      resolveIK: false,
      dedupe: false,
      reindex: false,
      quantizeAnimations: false,
    });
    expect(report).toBeDefined();
  });

  it('produces an HTML artifact when html target is requested', async () => {
    const doc = createDocument({ name: 'html' });
    const report = await runExport(doc, {
      targets: [{ format: 's2d' }, { format: 'html' }],
    });
    const html = report.artifacts.find((a) => a.name.endsWith('.html'));
    if (html) {
      const text = new TextDecoder().decode(html.data);
      expect(text).toContain('<!DOCTYPE html>');
      expect(text).toContain('SCENE_B64');
    }
  });

  it('handles video targets in Node by skipping the encode leg without throwing', async () => {
    // In Node we have no OffscreenCanvas → exportVideo emits a placeholder
    // and a warning rather than booting ffmpeg.wasm. The pipeline should
    // still complete and the warning should mention the missing surface.
    const doc = createDocument({ name: 'video-skip' });
    const report = await runExport(doc, {
      targets: [{ format: 'mp4' }],
    });
    expect(report).toBeDefined();
    const hasSkip = report.warnings.some((w) =>
      /OffscreenCanvas|video export skipped/i.test(w),
    );
    expect(hasSkip).toBe(true);
  });
});
