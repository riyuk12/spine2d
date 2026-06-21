/**
 * Shared structured logger for bone-edit dispatches.
 *
 * Mirrors the editor app's `apps/editor/src/render/debug.ts` but lives
 * inside `@s2d/viewport` so the tools can use it without taking a
 * cross-package dep on the editor.
 */

import type { DocumentStore, Id, Transform } from '@s2d/document';

interface DebugToggle { enabled?: boolean }

function getDebug(): DebugToggle {
  return (globalThis as unknown as { __s2d_DEBUG?: DebugToggle }).__s2d_DEBUG ?? { enabled: true };
}

function fmtTRS(t: Transform | null | undefined): string {
  if (!t) return 'null';
  const f = (n: number) => (Math.abs(n) < 1e-6 ? '0' : n.toFixed(4));
  return `{pos=[${f(t.position[0])},${f(t.position[1])}] rot=${f(t.rotation)} scale=[${f(t.scale[0])},${f(t.scale[1])}]}`;
}

/**
 * Wrap a `setBoneTransform` dispatch with `[s2d:pose]` before/after logs.
 *
 * The caller passes the store and bone id; we snapshot the bind transform
 * before invoking the supplied dispatch fn, then snapshot again after.
 */
export function logBoneEdit(
  store: DocumentStore,
  boneId: Id,
  dispatch: () => void,
): void {
  const dbg = getDebug();
  if (dbg.enabled === false) {
    dispatch();
    return;
  }
  const beforeBone = store.getState().skeleton.bones[boneId];
  const before = beforeBone ? { ...beforeBone.bind } : null;
  const name = beforeBone?.name ?? boneId;
  dispatch();
  const afterBone = store.getState().skeleton.bones[boneId];
  const after = afterBone ? afterBone.bind : null;
  // eslint-disable-next-line no-console
  console.info(`[s2d:pose] bone=${name} localBefore=${fmtTRS(before as Transform | null)} localAfter=${fmtTRS(after)}`);
}
