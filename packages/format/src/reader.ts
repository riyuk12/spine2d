/**
 * Zero-copy reader over an `.s2d` ArrayBuffer.
 *
 * `loadScene` returns a `SceneView` that is just a thin wrapper around the
 * underlying ByteBuffer + a root `Scene` accessor. The runtime does not parse
 * or copy — each field access reads directly from the binary payload.
 *
 * Numeric arrays (vertices, indices, etc.) are exposed as typed-array views
 * over the original buffer. They are valid for the lifetime of the source
 * ArrayBuffer.
 */

import * as flatbuffers from 'flatbuffers';
import * as fb from './generated/scene_generated.js';

export interface SceneView {
  /** Underlying ByteBuffer (useful for caching). */
  readonly bb: flatbuffers.ByteBuffer;
  /** FlatBuffers root accessor. */
  readonly scene: fb.Scene;
  /** Convenience: schema version from Header. */
  readonly version: number;
  /** Convenience: file flags. */
  readonly flags: number;
}

export class S2DFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'S2DFormatError';
  }
}

const MAGIC = 0x53324400; // "S2D\0"

/**
 * Wrap an ArrayBuffer of `.s2d` bytes in a zero-copy view.
 *
 * Throws `S2DFormatError` if the magic number is wrong or the buffer is too
 * short to contain a header.
 */
export function loadScene(buffer: ArrayBuffer | Uint8Array): SceneView {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.byteLength < 8) {
    throw new S2DFormatError(`buffer too small (${bytes.byteLength}B) to be a valid .s2d file`);
  }
  const bb = new flatbuffers.ByteBuffer(bytes);
  const scene = fb.Scene.getRootAsScene(bb);
  const header = scene.header();
  if (!header) {
    throw new S2DFormatError('missing Header table');
  }
  const magic = header.magic();
  if (magic !== MAGIC) {
    throw new S2DFormatError(
      `bad magic: 0x${magic.toString(16).padStart(8, '0')} (expected 0x53324400)`,
    );
  }
  return {
    bb,
    scene,
    version: header.version(),
    flags: header.flags(),
  };
}

/** Re-export the FlatBuffers binding namespace for advanced consumers. */
export * as raw from './generated/scene_generated.js';
