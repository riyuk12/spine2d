/**
 * Condition evaluation.
 *
 * Conditions are arranged as an AND/OR tree whose leaves compare an input's
 * current value against a constant. The tree is evaluated recursively but
 * tail-flat: `evaluateGroup` short-circuits on the first deciding child.
 *
 * Input lookup is O(1) via a `Map<string, number>` built once at runtime
 * construction time (`inputIndexMap`). If a condition names an unknown input
 * the comparison returns `false` — we prefer safe defaults over throwing on
 * the hot path because the validator (`validateMachine`) catches such errors
 * at editor save time.
 */

import type { Condition, ConditionGroup, InputValues, StateMachine } from './types.js';

/**
 * Build a `inputId → numeric index` lookup map from the machine definition.
 *
 * Must be called once at runtime construction; the result is reused for every
 * condition evaluation and blend-tree input read. Reusing the same `Map`
 * instance across ticks is what keeps condition evaluation allocation-free.
 */
export function inputIndexMap(machine: StateMachine): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < machine.inputs.length; i++) {
    const input = machine.inputs[i]!;
    map.set(input.id, i);
  }
  return map;
}

/**
 * Evaluate a single leaf condition. Returns false for any unresolvable
 * reference (unknown input).
 */
export function evaluateCondition(
  cond: Condition,
  inputs: InputValues,
  inputMap: Map<string, number>,
): boolean {
  const idx = inputMap.get(cond.inputId);
  if (idx === undefined) return false;

  switch (cond.op) {
    case 'true':
      return (inputs.values[idx] ?? 0) !== 0;
    case 'false':
      return (inputs.values[idx] ?? 0) === 0;
    case 'fired':
      return (inputs.triggers[idx] ?? 0) !== 0;
    case 'eq':
      return (inputs.values[idx] ?? 0) === (cond.value ?? 0);
    case 'neq':
      return (inputs.values[idx] ?? 0) !== (cond.value ?? 0);
    case 'gt':
      return (inputs.values[idx] ?? 0) > (cond.value ?? 0);
    case 'gte':
      return (inputs.values[idx] ?? 0) >= (cond.value ?? 0);
    case 'lt':
      return (inputs.values[idx] ?? 0) < (cond.value ?? 0);
    case 'lte':
      return (inputs.values[idx] ?? 0) <= (cond.value ?? 0);
    default:
      return false;
  }
}

/**
 * Recursively evaluate an AND/OR group. Empty AND groups are `true`; empty
 * OR groups are `false`. Short-circuits on the first deciding child.
 */
export function evaluateGroup(
  group: ConditionGroup,
  inputs: InputValues,
  inputMap: Map<string, number>,
): boolean {
  const conds = group.conditions;
  if (group.kind === 'and') {
    if (conds.length === 0) return true;
    for (let i = 0; i < conds.length; i++) {
      const child = conds[i]!;
      const pass = isGroup(child)
        ? evaluateGroup(child, inputs, inputMap)
        : evaluateCondition(child, inputs, inputMap);
      if (!pass) return false;
    }
    return true;
  }
  // or
  if (conds.length === 0) return false;
  for (let i = 0; i < conds.length; i++) {
    const child = conds[i]!;
    const pass = isGroup(child)
      ? evaluateGroup(child, inputs, inputMap)
      : evaluateCondition(child, inputs, inputMap);
    if (pass) return true;
  }
  return false;
}

function isGroup(c: Condition | ConditionGroup): c is ConditionGroup {
  return (c as ConditionGroup).kind === 'and' || (c as ConditionGroup).kind === 'or';
}

/**
 * Walk every leaf condition of a group, invoking the visitor on each. Useful
 * for runtime trigger-tracking and validator checks.
 */
export function forEachLeafCondition(
  group: ConditionGroup,
  fn: (c: Condition) => void,
): void {
  for (let i = 0; i < group.conditions.length; i++) {
    const child = group.conditions[i]!;
    if (isGroup(child)) {
      forEachLeafCondition(child, fn);
    } else {
      fn(child);
    }
  }
}
