/**
 * MaxRects bin-packing — single-bin variant with the Best Short Side Fit
 * (BSSF) placement heuristic.
 *
 * Reference: Jukka Jylänki, "A Thousand Ways to Pack the Bin" (2010), §4.
 *
 * No rotation support — kept simple per the @s2d/assets contract; the
 * `rotated` field in `AtlasRect` is always emitted as `false`.
 *
 * This module is decoupled from `ImageBitmap` so it can be unit-tested with
 * plain { w, h, id } inputs.
 */

import type { Atlas, AtlasRect, ImportedAsset } from '../types.js';

export interface PackInput {
  id: string;
  w: number;
  h: number;
}

export interface PackedRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotated: false;
}

export interface PackResult {
  width: number;
  height: number;
  rects: PackedRect[];
  /** Inputs that could not be placed. Empty on success. */
  unplaced: PackInput[];
}

interface FreeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const INF = Number.POSITIVE_INFINITY;

function scoreBSSF(rect: FreeRect, w: number, h: number): {
  score1: number;
  score2: number;
} {
  if (rect.w < w || rect.h < h) {
    return { score1: INF, score2: INF };
  }
  const leftoverW = rect.w - w;
  const leftoverH = rect.h - h;
  const shortSide = Math.min(leftoverW, leftoverH);
  const longSide = Math.max(leftoverW, leftoverH);
  return { score1: shortSide, score2: longSide };
}

function findBestFreeRect(
  freeRects: FreeRect[],
  w: number,
  h: number,
): { idx: number; score1: number; score2: number } | null {
  let bestIdx = -1;
  let bestScore1 = INF;
  let bestScore2 = INF;
  for (let i = 0; i < freeRects.length; i++) {
    const fr = freeRects[i]!;
    const { score1, score2 } = scoreBSSF(fr, w, h);
    if (score1 < bestScore1 || (score1 === bestScore1 && score2 < bestScore2)) {
      bestScore1 = score1;
      bestScore2 = score2;
      bestIdx = i;
    }
  }
  if (bestIdx < 0 || bestScore1 === INF) return null;
  return { idx: bestIdx, score1: bestScore1, score2: bestScore2 };
}

/** Subtract `used` from `free`, producing up to 4 new free rectangles. */
function splitFreeRect(free: FreeRect, used: FreeRect): FreeRect[] {
  // Non-intersection → unchanged.
  if (
    used.x >= free.x + free.w ||
    used.x + used.w <= free.x ||
    used.y >= free.y + free.h ||
    used.y + used.h <= free.y
  ) {
    return [free];
  }

  const out: FreeRect[] = [];

  // Top strip.
  if (used.y > free.y && used.y < free.y + free.h) {
    out.push({ x: free.x, y: free.y, w: free.w, h: used.y - free.y });
  }
  // Bottom strip.
  if (used.y + used.h < free.y + free.h) {
    out.push({
      x: free.x,
      y: used.y + used.h,
      w: free.w,
      h: free.y + free.h - (used.y + used.h),
    });
  }
  // Left strip.
  if (used.x > free.x && used.x < free.x + free.w) {
    out.push({ x: free.x, y: free.y, w: used.x - free.x, h: free.h });
  }
  // Right strip.
  if (used.x + used.w < free.x + free.w) {
    out.push({
      x: used.x + used.w,
      y: free.y,
      w: free.x + free.w - (used.x + used.w),
      h: free.h,
    });
  }

  return out;
}

/** Drop free rects that are entirely contained inside another free rect. */
function pruneFreeList(freeRects: FreeRect[]): void {
  for (let i = 0; i < freeRects.length; i++) {
    const a = freeRects[i]!;
    for (let j = i + 1; j < freeRects.length; j++) {
      const b = freeRects[j]!;
      if (
        a.x >= b.x &&
        a.y >= b.y &&
        a.x + a.w <= b.x + b.w &&
        a.y + a.h <= b.y + b.h
      ) {
        freeRects.splice(i, 1);
        i--;
        break;
      }
      if (
        b.x >= a.x &&
        b.y >= a.y &&
        b.x + b.w <= a.x + a.w &&
        b.y + b.h <= a.y + a.h
      ) {
        freeRects.splice(j, 1);
        j--;
      }
    }
  }
}

/**
 * Pack `inputs` into a single bin of `binW × binH` using BSSF.
 *
 * Items are tried in the order given — callers typically sort by area-desc
 * before invoking. Items that cannot be placed are returned in `unplaced`.
 */
export function packBin(
  inputs: PackInput[],
  binW: number,
  binH: number,
): PackResult {
  const freeRects: FreeRect[] = [{ x: 0, y: 0, w: binW, h: binH }];
  const placed: PackedRect[] = [];
  const remaining: PackInput[] = [];

  for (const item of inputs) {
    if (item.w <= 0 || item.h <= 0) continue;
    if (item.w > binW || item.h > binH) {
      remaining.push(item);
      continue;
    }
    const best = findBestFreeRect(freeRects, item.w, item.h);
    if (!best) {
      remaining.push(item);
      continue;
    }
    const target = freeRects[best.idx]!;
    const used: FreeRect = { x: target.x, y: target.y, w: item.w, h: item.h };

    // Replace every overlapping free rect with its split remnants.
    for (let i = 0; i < freeRects.length; i++) {
      const fr = freeRects[i]!;
      const splits = splitFreeRect(fr, used);
      if (splits.length === 1 && splits[0] === fr) continue;
      freeRects.splice(i, 1, ...splits);
      i += splits.length - 1;
    }
    pruneFreeList(freeRects);

    placed.push({
      id: item.id,
      x: used.x,
      y: used.y,
      w: used.w,
      h: used.h,
      rotated: false,
    });
  }

  return {
    width: binW,
    height: binH,
    rects: placed,
    unplaced: remaining,
  };
}

/**
 * High-level entry point: pack `assets` into a single square bin of side
 * `maxSize`. Returns `null` if any asset fails to place — the caller can
 * retry with a larger bin.
 *
 * Note: this only computes geometry. To produce a pixel atlas use
 * `buildAtlas` (which calls into here).
 */
export function packMaxRects(
  assets: ImportedAsset[],
  maxSize = 2048,
): Atlas | null {
  // Sort copy by area desc — original array left untouched.
  const sorted = [...assets].sort(
    (a, b) => b.bitmap.width * b.bitmap.height - a.bitmap.width * a.bitmap.height,
  );

  const inputs: PackInput[] = sorted.map((a) => ({
    id: a.id,
    w: a.bitmap.width,
    h: a.bitmap.height,
  }));

  const result = packBin(inputs, maxSize, maxSize);
  if (result.unplaced.length > 0) return null;

  const rects: AtlasRect[] = result.rects.map((r) => ({
    assetId: r.id,
    x: r.x,
    y: r.y,
    w: r.w,
    h: r.h,
    rotated: false,
  }));

  // Note: data is `undefined`-ish here. `packMaxRects` only does layout —
  // pixel data is filled in by `buildAtlas`. We satisfy the type by emitting
  // a 0×0 placeholder Uint8Array; callers that just want geometry can ignore.
  return {
    width: maxSize,
    height: maxSize,
    format: 'rgba8',
    data: new Uint8Array(0),
    rects,
  };
}
