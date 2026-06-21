/**
 * Structured debug logging toggle.
 *
 * Mirrors mmp's `[mmp:xxx]` instrumentation with `[s2d:xxx]` prefixes so
 * the two pipelines can be diffed line-by-line. All logs are gated by
 * `DEBUG.enabled` (default true in dev, false in prod) and most are
 * additionally throttled by `DEBUG.throttleMs`.
 */

const isProd =
  typeof import.meta !== 'undefined' &&
  (import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD === true;

export const DEBUG = {
  enabled: !isProd,
  throttleMs: 500,
};

/**
 * Extract the 6 affine components from a column-major 3x3:
 *   m = [a, b, 0, c, d, 0, tx, ty, 1] → [a, b, c, d, tx, ty]
 */
export function mat3Summary(m: ArrayLike<number> | undefined | null): [number, number, number, number, number, number] {
  if (!m) return [0, 0, 0, 0, 0, 0];
  return [
    (m[0] as number) ?? 0,
    (m[1] as number) ?? 0,
    (m[3] as number) ?? 0,
    (m[4] as number) ?? 0,
    (m[6] as number) ?? 0,
    (m[7] as number) ?? 0,
  ];
}

/** Round each component to a stable precision so diffs are cleaner. */
export function fmtAffine(a: ArrayLike<number>): string {
  const f = (n: number) => {
    if (!Number.isFinite(n)) return String(n);
    return Math.abs(n) < 1e-6 ? '0' : n.toFixed(4);
  };
  return `[${f(a[0] as number)},${f(a[1] as number)},${f(a[2] as number)},${f(a[3] as number)},${f(a[4] as number)},${f(a[5] as number)}]`;
}

export function fmtTRS(t: {
  position: readonly [number, number];
  rotation: number;
  scale: readonly [number, number];
  shear?: readonly [number, number];
} | null | undefined): string {
  if (!t) return 'null';
  const f = (n: number) => (Math.abs(n) < 1e-6 ? '0' : n.toFixed(4));
  return `{pos=[${f(t.position[0])},${f(t.position[1])}] rot=${f(t.rotation)} scale=[${f(t.scale[0])},${f(t.scale[1])}]}`;
}
