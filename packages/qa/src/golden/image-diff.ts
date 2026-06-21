// @ts-ignore - pixelmatch ships as ESM with a default export
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

export interface DiffOptions {
  /** Matching threshold, 0 strict ... 1 lenient. Default 0.1. */
  threshold?: number;
  /** Detect anti-aliased pixels. Default true. */
  includeAA?: boolean;
  /** Pixel-mismatch alpha for the diff image. Default 0.5. */
  alpha?: number;
  /** RGB triple used to highlight diff pixels. Default red. */
  diffColor?: [number, number, number];
  /** If true, fail when image dimensions differ instead of resizing. Default true. */
  failOnSizeMismatch?: boolean;
}

export interface DiffResult {
  /** Number of mismatched pixels. */
  mismatch: number;
  /** Mismatch ratio in 0..1 (mismatch / totalPixels). */
  mismatchRatio: number;
  /** PNG buffer of the diff visualization. */
  diff: Buffer;
  /** Dimensions of the comparison. */
  width: number;
  height: number;
}

/**
 * Compare two PNG buffers pixel-by-pixel and return a diff visualisation.
 *
 * The buffers must be valid PNGs. The function decodes them, runs
 * `pixelmatch`, and re-encodes the visual diff.
 */
export function diffImages(
  actual: Buffer,
  expected: Buffer,
  opts: DiffOptions = {},
): DiffResult {
  const {
    threshold = 0.1,
    includeAA = true,
    alpha = 0.5,
    diffColor = [255, 0, 0],
    failOnSizeMismatch = true,
  } = opts;

  const a = PNG.sync.read(actual);
  const b = PNG.sync.read(expected);

  if (a.width !== b.width || a.height !== b.height) {
    if (failOnSizeMismatch) {
      throw new Error(
        `Image dimensions differ: actual ${a.width}x${a.height}, expected ${b.width}x${b.height}`,
      );
    }
  }

  const width = Math.min(a.width, b.width);
  const height = Math.min(a.height, b.height);
  const diff = new PNG({ width, height });

  const mismatch = pixelmatch(a.data, b.data, diff.data, width, height, {
    threshold,
    includeAA,
    alpha,
    diffColor,
  });

  return {
    mismatch,
    mismatchRatio: mismatch / (width * height),
    diff: PNG.sync.write(diff),
    width,
    height,
  };
}

/**
 * Assert variant used by tests. Throws if the mismatch ratio exceeds `maxRatio`.
 */
export function assertImagesMatch(
  actual: Buffer,
  expected: Buffer,
  maxRatio = 0.001,
  opts: DiffOptions = {},
): DiffResult {
  const result = diffImages(actual, expected, opts);
  if (result.mismatchRatio > maxRatio) {
    throw new Error(
      `Golden image mismatch: ${result.mismatch} px (${(result.mismatchRatio * 100).toFixed(4)}%) ` +
        `exceeds max ${(maxRatio * 100).toFixed(4)}%`,
    );
  }
  return result;
}
