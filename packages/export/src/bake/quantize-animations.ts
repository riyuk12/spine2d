/**
 * Quantize and prune animation keyframes.
 *
 * Two operations, in order:
 *   1. `compressTrack` (from `@s2d/animation`) — quantizes value channels
 *      to int16 within a property range. Lossy but bounded.
 *   2. `dropRedundantKeyframes` — removes interior keys whose value is
 *      reconstructable from its neighbours within `tolerance`.
 *
 * The bake operates per-track and is a pure `Document → Document`
 * transformation. Track types that don't have a numeric value (e.g.
 * `slot-attachment`) are passed through untouched.
 *
 * Tolerance comes from the quality preset (see `presets.ts`).
 */

import {
  compressTrack,
  decompressTrack,
  dropRedundantKeyframes,
  Interp,
  type Keyframe,
  type PropertyRange,
  type Track,
  TrackType,
} from '@s2d/animation';
import type { Document, KeyframeDoc, TrackDoc } from '@s2d/document';
import { newId } from '@s2d/document';

export interface QuantizeOptions {
  /** Per-component tolerance for `dropRedundantKeyframes`. */
  tolerance: number;
  /** Override per-track property range. Default derives from track property. */
  rangeFor?: (track: TrackDoc) => PropertyRange | undefined;
}

/**
 * Return a new document with each numeric track's keyframes
 * compressed-decompressed (quantization noise applied) and pruned.
 *
 * Tracks with non-numeric values, or fewer than 3 keyframes, are skipped.
 */
export function quantizeAnimations(document: Document, options: QuantizeOptions): Document {
  const out: Document = { ...document, animations: { ...document.animations } };

  for (const animId of Object.keys(out.animations)) {
    const anim = out.animations[animId]!;
    const newTracks: Record<string, TrackDoc> = { ...anim.tracks };
    const newKeyframes: Record<string, KeyframeDoc> = { ...anim.keyframes };

    for (const tid of Object.keys(newTracks)) {
      const track = newTracks[tid]!;
      const keys = track.keyframeIds
        .map((id) => newKeyframes[id])
        .filter((k): k is KeyframeDoc => !!k);
      if (keys.length < 3) continue;
      if (!isNumericTrack(track)) continue;

      const range = options.rangeFor?.(track) ?? defaultRange(track);
      if (!range) continue;
      const trackType = trackTypeFor(track);
      const animTrack = toAnimTrack(keys, trackType);
      // Quantize-decompress round-trip applies the lossy step.
      const compressed = compressTrack(animTrack, range);
      const reconstructed = decompressTrack(compressed);
      // Replace track keyframes with reconstructed values so subsequent
      // stages see the post-quantization data.
      const reconstructedTrack: Track = {
        type: trackType,
        targetIndex: 0,
        property: 0,
        keyframes: reconstructed,
      };
      dropRedundantKeyframes(reconstructedTrack, options.tolerance);
      const pruned = reconstructedTrack.keyframes;

      // Write back: delete old keyframes, generate new doc keyframes.
      for (const kid of track.keyframeIds) delete newKeyframes[kid];
      const newKidList: string[] = [];
      for (const k of pruned) {
        const id = newId();
        const kfDoc: KeyframeDoc = {
          id,
          time: k.time / 1000, // animation track times are in ms; doc uses seconds
          value: k.value.length === 1 ? (k.value[0] ?? 0) : Array.from(k.value),
          interpolation: interpToDoc(k.interp),
        };
        newKeyframes[id] = kfDoc;
        newKidList.push(id);
      }
      newTracks[tid] = { ...track, keyframeIds: newKidList };
    }

    out.animations[animId] = {
      ...anim,
      tracks: newTracks,
      keyframes: newKeyframes,
    };
  }

  return out;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isNumericTrack(t: TrackDoc): boolean {
  switch (t.target.kind) {
    case 'bone':
    case 'slot-color':
    case 'deform':
      return true;
    case 'slot-attachment':
    case 'draw-order':
    case 'event':
      return false;
  }
}

function defaultRange(t: TrackDoc): PropertyRange | undefined {
  if (t.target.kind === 'bone') {
    if (t.target.property === 'rotate') return { min: -Math.PI, max: Math.PI };
    if (t.target.property === 'scaleX' || t.target.property === 'scaleY') {
      return { min: 0, max: 8 };
    }
    // translate / shear use a generous canvas-aware range; -2048..2048 is safe
    return { min: -2048, max: 2048 };
  }
  if (t.target.kind === 'slot-color') return { min: 0, max: 1 };
  if (t.target.kind === 'deform') return { min: -512, max: 512 };
  return undefined;
}

function trackTypeFor(t: TrackDoc): TrackType {
  if (t.target.kind === 'bone') {
    if (t.target.property === 'rotate') return TrackType.BoneRotate;
    if (t.target.property === 'scaleX' || t.target.property === 'scaleY') return TrackType.BoneScale;
    return TrackType.BoneTranslate;
  }
  if (t.target.kind === 'slot-color') return TrackType.SlotColor;
  if (t.target.kind === 'deform') return TrackType.Deform;
  return TrackType.BoneTranslate;
}

function toAnimTrack(keys: readonly KeyframeDoc[], type: TrackType): Track {
  const sorted = [...keys].sort((a, b) => a.time - b.time);
  const out: Keyframe[] = sorted.map((k) => {
    const v = k.value;
    const value =
      typeof v === 'number'
        ? new Float32Array([v])
        : Array.isArray(v)
          ? new Float32Array(v.map((x) => (typeof x === 'number' ? x : 0)))
          : new Float32Array([0]);
    return {
      time: k.time * 1000,
      value,
      interp: interpFromDoc(k.interpolation),
    };
  });
  return { type, targetIndex: 0, property: 0, keyframes: out };
}

function interpFromDoc(s: KeyframeDoc['interpolation']): Interp {
  switch (s) {
    case 'stepped':
      return Interp.Stepped;
    case 'bezier':
      return Interp.Bezier;
    case 'linear':
    default:
      return Interp.Linear;
  }
}

function interpToDoc(i: Interp): KeyframeDoc['interpolation'] {
  switch (i) {
    case Interp.Stepped:
      return 'stepped';
    case Interp.Bezier:
      return 'bezier';
    case Interp.Linear:
    default:
      return 'linear';
  }
}
