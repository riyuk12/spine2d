/**
 * File System Access API persistence with a download/upload fallback.
 *
 *  - `.s2dproj` → JSON (human-readable, VCS-friendly).
 *  - `.s2d`     → binary placeholder; the export pipeline (module 16)
 *                 will eventually generate the real FlatBuffers payload.
 */

import type { Document as S2DDocument } from '../types.js';
import { documentToJSON, documentFromJSON } from '../serialize.js';

// Local alias to avoid colliding with `lib.dom.d.ts`'s global `Document`.
type Doc = S2DDocument;

// ---------------------------------------------------------------------------
// Type shims for the File System Access API — keeps us building on Node TS.
// ---------------------------------------------------------------------------

interface FSAFilePickerType {
  description?: string;
  accept: Record<string, string[]>;
}

interface FSAOpenOptions {
  types?: FSAFilePickerType[];
  multiple?: boolean;
  excludeAcceptAllOption?: boolean;
}

interface FSASaveOptions {
  suggestedName?: string;
  types?: FSAFilePickerType[];
  excludeAcceptAllOption?: boolean;
}

interface FSAWritable {
  write(data: BufferSource | Blob | string): Promise<void>;
  close(): Promise<void>;
}

interface FSAFileHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<FSAWritable>;
}

declare global {
  interface Window {
    showOpenFilePicker?: (opts?: FSAOpenOptions) => Promise<FSAFileHandle[]>;
    showSaveFilePicker?: (opts?: FSASaveOptions) => Promise<FSAFileHandle>;
  }
}

// ---------------------------------------------------------------------------
// Format detection
// ---------------------------------------------------------------------------

export type FileFormat = 'project-json' | 'binary';

export function formatFromName(name: string): FileFormat {
  if (name.toLowerCase().endsWith('.s2d')) return 'binary';
  return 'project-json';
}

const ACCEPT_TYPES: FSAFilePickerType[] = [
  { description: 'Spine2D Project', accept: { 'application/json': ['.s2dproj'] } },
  { description: 'Spine2D Binary', accept: { 'application/octet-stream': ['.s2d'] } },
];

function hasFSA(): boolean {
  return (
    typeof globalThis !== 'undefined' &&
    typeof (globalThis as { window?: Window }).window !== 'undefined' &&
    typeof (globalThis as { window: Window }).window.showSaveFilePicker === 'function'
  );
}

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

/**
 * Serializes a document for a target extension. For the binary format we
 * currently emit a length-prefixed JSON envelope as a placeholder — the
 * real `.s2d` writer lives in `@s2d/format` and will replace this when the
 * export pipeline is wired up.
 */
export function serializeForFile(doc: Doc, format: FileFormat): Blob {
  if (format === 'project-json') {
    return new Blob([documentToJSON(doc, /*pretty*/ true)], {
      type: 'application/json',
    });
  }
  // Binary placeholder: 4-byte magic 'S2D\0' + JSON UTF-8 body.
  const body = new TextEncoder().encode(documentToJSON(doc));
  const buf = new Uint8Array(4 + body.byteLength);
  buf.set([0x53, 0x32, 0x44, 0x00], 0); // 'S2D\0'
  buf.set(body, 4);
  return new Blob([buf], { type: 'application/octet-stream' });
}

export async function deserializeFromBlob(
  blob: Blob,
  format: FileFormat,
): Promise<Doc> {
  if (format === 'project-json') {
    return documentFromJSON(await blob.text());
  }
  const arr = new Uint8Array(await blob.arrayBuffer());
  // Tolerate either the magic-prefixed placeholder or raw JSON.
  if (arr.length >= 4 && arr[0] === 0x53 && arr[1] === 0x32 && arr[2] === 0x44 && arr[3] === 0x00) {
    const body = arr.subarray(4);
    return documentFromJSON(new TextDecoder().decode(body));
  }
  return documentFromJSON(new TextDecoder().decode(arr));
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface SaveToFileOptions {
  /** Override filename suggestion (default `${meta.name}.s2dproj`). */
  suggestedName?: string;
  /** Force a particular format regardless of extension. */
  format?: FileFormat;
}

/**
 * Saves a document via the File System Access API where available, falling
 * back to a temporary anchor download for other browsers.
 */
export async function saveToFile(doc: Doc, opts: SaveToFileOptions = {}): Promise<void> {
  const suggested = opts.suggestedName ?? `${doc.meta.name || 'untitled'}.s2dproj`;
  const format = opts.format ?? formatFromName(suggested);
  const blob = serializeForFile(doc, format);

  if (hasFSA()) {
    const win = (globalThis as { window: Window }).window;
    const handle = await win.showSaveFilePicker!({
      suggestedName: suggested,
      types: ACCEPT_TYPES,
    });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return;
  }

  // Fallback: anchor-download.
  downloadBlob(blob, suggested);
}

/**
 * Opens a project via the File System Access API where available, falling
 * back to a hidden `<input type=file>` for other browsers.
 */
export async function openFromFile(): Promise<Doc> {
  if (hasFSA()) {
    const win = (globalThis as { window: Window }).window;
    const [handle] = await win.showOpenFilePicker!({
      types: ACCEPT_TYPES,
      multiple: false,
    });
    if (!handle) throw new Error('No file selected.');
    const file = await handle.getFile();
    return deserializeFromBlob(file, formatFromName(file.name));
  }
  const file = await pickFileFallback();
  return deserializeFromBlob(file, formatFromName(file.name));
}

// ---------------------------------------------------------------------------
// Fallback DOM helpers
// ---------------------------------------------------------------------------

function downloadBlob(blob: Blob, filename: string): void {
  const doc = (globalThis as { document?: { createElement(t: string): unknown; body: { appendChild(n: unknown): void; removeChild(n: unknown): void } } }).document;
  if (!doc || typeof URL === 'undefined') {
    throw new Error('saveToFile: no DOM available for fallback download.');
  }
  const url = URL.createObjectURL(blob);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const a = (doc as any).createElement('a');
  a.href = url;
  a.download = filename;
  (doc as { body: { appendChild(n: unknown): void; removeChild(n: unknown): void } }).body.appendChild(a);
  a.click();
  (doc as { body: { appendChild(n: unknown): void; removeChild(n: unknown): void } }).body.removeChild(a);
  URL.revokeObjectURL(url);
}

function pickFileFallback(): Promise<File> {
  return new Promise((resolve, reject) => {
    const doc = (globalThis as { document?: unknown }).document;
    if (!doc) {
      reject(new Error('openFromFile: no DOM available for fallback picker.'));
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const input: any = (doc as any).createElement('input');
    input.type = 'file';
    input.accept = '.s2dproj,.s2d,application/json,application/octet-stream';
    input.onchange = () => {
      const f = input.files?.[0];
      if (f) resolve(f);
      else reject(new Error('No file selected.'));
    };
    input.click();
  });
}
