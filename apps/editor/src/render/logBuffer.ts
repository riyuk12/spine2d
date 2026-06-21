/**
 * In-memory ring buffer that tees `console.log/info/warn` into
 * `window.__s2d_logBuf` for later "Dump Logs" copy-to-clipboard.
 *
 * Mirrors mmp's identical buffer so the two streams can be diffed.
 */

const MAX_LINES = 500;

declare global {
  // eslint-disable-next-line no-var
  var __s2d_logBuf: string[] | undefined;
}

let installed = false;

function stringify(args: unknown[]): string {
  return args
    .map((a) => {
      if (typeof a === 'string') return a;
      try {
        return JSON.stringify(a);
      } catch {
        return String(a);
      }
    })
    .join(' ');
}

export function installLogBuffer(): void {
  if (installed) return;
  installed = true;
  const target = (globalThis as unknown as { __s2d_logBuf?: string[] });
  if (!Array.isArray(target.__s2d_logBuf)) target.__s2d_logBuf = [];
  const buf = target.__s2d_logBuf!;

  const orig = {
    log: console.log.bind(console),
    info: console.info.bind(console),
    warn: console.warn.bind(console),
  };

  const push = (level: string, args: unknown[]): void => {
    const line = `${level} ${stringify(args)}`;
    buf.push(line);
    if (buf.length > MAX_LINES) buf.splice(0, buf.length - MAX_LINES);
  };

  console.log = (...args: unknown[]) => {
    push('LOG', args);
    orig.log(...args);
  };
  console.info = (...args: unknown[]) => {
    push('INFO', args);
    orig.info(...args);
  };
  console.warn = (...args: unknown[]) => {
    push('WARN', args);
    orig.warn(...args);
  };
}

export function dumpLogs(): void {
  const buf = (globalThis as unknown as { __s2d_logBuf?: string[] }).__s2d_logBuf ?? [];
  const text = buf.join('\n');
  const n = buf.length;
  const finish = () => {
    // eslint-disable-next-line no-console
    console.info(`[s2d] copied ${n} log lines`);
  };
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).then(finish).catch(finish);
  } else {
    finish();
  }
}
