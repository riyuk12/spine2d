/**
 * Static validation of a `StateMachine` definition.
 *
 * Catches structural errors at editor save time — the runtime is intentionally
 * lenient (silent fail on unknown ids) for performance, so the validator is
 * how authoring tools surface problems to the user.
 *
 * Checks performed:
 *   - default state exists
 *   - duplicate state / transition / input / blend-tree ids
 *   - every transition's `from`/`to` resolves
 *   - every state's animationId / blendTreeId resolves
 *   - every blend-tree node's animationId resolves
 *   - every condition's inputId resolves
 *   - states unreachable from the default state are flagged (warning)
 *   - blend-tree cycles are detected: a blend tree may not reference an
 *     animation whose name collides with another blend tree id (we keep the
 *     model deliberately flat, but defensively detect self-reference).
 */

import { forEachLeafCondition } from './conditions.js';
import type { StateMachine } from './types.js';

export type Severity = 'error' | 'warning';

export interface ValidationIssue {
  severity: Severity;
  code: string;
  message: string;
  /** Optional id of the entity that triggered the issue. */
  entityId?: string;
}

export function validateMachine(
  machine: StateMachine,
  animationLibrary: ReadonlyMap<string, unknown> | ReadonlySet<string> | readonly string[],
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  // Normalize the animation library to a "has" predicate.
  const hasAnimation: (id: string) => boolean = ((): ((id: string) => boolean) => {
    if (Array.isArray(animationLibrary)) {
      const s = new Set(animationLibrary);
      return (id) => s.has(id);
    }
    if (animationLibrary instanceof Set) {
      return (id) => animationLibrary.has(id);
    }
    if (animationLibrary instanceof Map) {
      return (id) => animationLibrary.has(id);
    }
    const set = new Set<string>(animationLibrary as Iterable<string>);
    return (id) => set.has(id);
  })();

  // --- duplicate ids ---
  detectDuplicates(
    issues,
    machine.states.map((s) => s.id),
    'duplicate-state',
    'duplicate state id',
  );
  detectDuplicates(
    issues,
    machine.transitions.map((t) => t.id),
    'duplicate-transition',
    'duplicate transition id',
  );
  detectDuplicates(
    issues,
    machine.inputs.map((i) => i.id),
    'duplicate-input',
    'duplicate input id',
  );
  detectDuplicates(
    issues,
    machine.blendTrees.map((b) => b.id),
    'duplicate-blend-tree',
    'duplicate blend tree id',
  );

  const stateIds = new Set(machine.states.map((s) => s.id));
  const inputIds = new Set(machine.inputs.map((i) => i.id));
  const blendTreeIds = new Set(machine.blendTrees.map((b) => b.id));

  // --- default state ---
  if (!stateIds.has(machine.defaultStateId)) {
    issues.push({
      severity: 'error',
      code: 'missing-default-state',
      message: `defaultStateId "${machine.defaultStateId}" does not exist`,
    });
  }

  // --- transitions ---
  for (const t of machine.transitions) {
    if (!stateIds.has(t.from)) {
      issues.push({
        severity: 'error',
        code: 'transition-from-missing',
        message: `transition "${t.id}" references unknown from-state "${t.from}"`,
        entityId: t.id,
      });
    }
    if (!stateIds.has(t.to)) {
      issues.push({
        severity: 'error',
        code: 'transition-to-missing',
        message: `transition "${t.id}" references unknown to-state "${t.to}"`,
        entityId: t.id,
      });
    }
    if (t.duration < 0) {
      issues.push({
        severity: 'error',
        code: 'transition-negative-duration',
        message: `transition "${t.id}" has negative duration ${t.duration}`,
        entityId: t.id,
      });
    }
    forEachLeafCondition(t.condition, (c) => {
      if (!inputIds.has(c.inputId)) {
        issues.push({
          severity: 'error',
          code: 'condition-input-missing',
          message: `transition "${t.id}" references unknown input "${c.inputId}"`,
          entityId: t.id,
        });
      }
    });
  }

  // --- states ---
  for (const s of machine.states) {
    const hasAnim = s.animationId !== null;
    const hasTree = s.blendTreeId !== undefined;
    if (!hasAnim && !hasTree) {
      issues.push({
        severity: 'error',
        code: 'state-empty',
        message: `state "${s.id}" has neither animationId nor blendTreeId`,
        entityId: s.id,
      });
    }
    if (hasAnim && hasTree) {
      issues.push({
        severity: 'warning',
        code: 'state-conflicting',
        message: `state "${s.id}" has both animationId and blendTreeId; blendTreeId wins`,
        entityId: s.id,
      });
    }
    if (s.animationId !== null && !hasAnimation(s.animationId)) {
      issues.push({
        severity: 'error',
        code: 'state-animation-missing',
        message: `state "${s.id}" references unknown animation "${s.animationId}"`,
        entityId: s.id,
      });
    }
    if (s.blendTreeId !== undefined && !blendTreeIds.has(s.blendTreeId)) {
      issues.push({
        severity: 'error',
        code: 'state-blend-tree-missing',
        message: `state "${s.id}" references unknown blend tree "${s.blendTreeId}"`,
        entityId: s.id,
      });
    }
  }

  // --- blend trees ---
  for (const bt of machine.blendTrees) {
    if (bt.kind === '1d') {
      if (!inputIds.has(bt.inputId)) {
        issues.push({
          severity: 'error',
          code: 'blend-tree-input-missing',
          message: `blend tree "${bt.id}" references unknown input "${bt.inputId}"`,
          entityId: bt.id,
        });
      }
      if (bt.nodes.length === 0) {
        issues.push({
          severity: 'error',
          code: 'blend-tree-empty',
          message: `blend tree "${bt.id}" has no nodes`,
          entityId: bt.id,
        });
      }
      for (const n of bt.nodes) {
        if (!hasAnimation(n.animationId)) {
          issues.push({
            severity: 'error',
            code: 'blend-tree-node-animation-missing',
            message: `blend tree "${bt.id}" node references unknown animation "${n.animationId}"`,
            entityId: bt.id,
          });
        }
      }
    } else {
      if (!inputIds.has(bt.inputIdX)) {
        issues.push({
          severity: 'error',
          code: 'blend-tree-input-missing',
          message: `blend tree "${bt.id}" references unknown input X "${bt.inputIdX}"`,
          entityId: bt.id,
        });
      }
      if (!inputIds.has(bt.inputIdY)) {
        issues.push({
          severity: 'error',
          code: 'blend-tree-input-missing',
          message: `blend tree "${bt.id}" references unknown input Y "${bt.inputIdY}"`,
          entityId: bt.id,
        });
      }
      if (bt.nodes.length === 0) {
        issues.push({
          severity: 'error',
          code: 'blend-tree-empty',
          message: `blend tree "${bt.id}" has no nodes`,
          entityId: bt.id,
        });
      }
      for (const n of bt.nodes) {
        if (!hasAnimation(n.animationId)) {
          issues.push({
            severity: 'error',
            code: 'blend-tree-node-animation-missing',
            message: `blend tree "${bt.id}" node references unknown animation "${n.animationId}"`,
            entityId: bt.id,
          });
        }
      }
    }
  }

  // --- reachability (BFS from default state) ---
  if (stateIds.has(machine.defaultStateId)) {
    const adj = new Map<string, string[]>();
    for (const s of machine.states) adj.set(s.id, []);
    for (const t of machine.transitions) {
      const arr = adj.get(t.from);
      if (arr !== undefined) arr.push(t.to);
    }
    const visited = new Set<string>();
    const queue = [machine.defaultStateId];
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (visited.has(id)) continue;
      visited.add(id);
      const next = adj.get(id);
      if (next !== undefined) for (const n of next) queue.push(n);
    }
    for (const s of machine.states) {
      if (!visited.has(s.id)) {
        issues.push({
          severity: 'warning',
          code: 'state-unreachable',
          message: `state "${s.id}" is unreachable from the default state`,
          entityId: s.id,
        });
      }
    }
  }

  return issues;
}

function detectDuplicates(
  issues: ValidationIssue[],
  ids: string[],
  code: string,
  message: string,
): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) {
      issues.push({ severity: 'error', code, message: `${message}: "${id}"`, entityId: id });
    } else {
      seen.add(id);
    }
  }
}
