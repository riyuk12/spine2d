/**
 * BoneOverlay — draws all bones as SVG line-with-pyramid (Blender / Spine style).
 *
 * Bones are world-space line segments; we transform them to CSS-pixel
 * overlay space via the supplied `worldToScreen` projector. Selected bones
 * are highlighted; the "primary" selection is brighter still.
 *
 * The same component is used to render onion-skin ghosts: pass a `tint`
 * CSS color plus an `opacity` < 1 and `outlineOnly` to draw the skeleton
 * as a translucent wireframe (no fills, no head/tip dots, no selection
 * styling). This lets us reuse one SVG layer per ghost frame instead of
 * a separate canvas pass.
 */

import type { JSX } from 'react';
import type { Id } from '@s2d/document';
import type { BoneFrame } from '../hit-test.js';

export interface BoneOverlayProps {
  frames: Map<Id, BoneFrame>;
  worldToScreen: (wx: number, wy: number) => readonly [number, number];
  primaryId?: Id | null;
  selectedIds?: ReadonlySet<Id>;
  /** Half-width of the octahedron at the bone's midpoint, in CSS pixels. */
  thicknessPx?: number;
  /**
   * Onion-skin mode: render only outlined bone wireframes in the given
   * tint, ignoring selection/primary highlighting. Used by the viewport's
   * onion-skin layer.
   */
  outlineOnly?: boolean;
  /** CSS color (e.g. `rgba(255,158,64,0.3)`) applied as stroke when `outlineOnly`. */
  tint?: string;
  /** Overall opacity for the whole overlay layer (applied to the wrapping <g>). */
  opacity?: number;
}

export function BoneOverlay(props: BoneOverlayProps): JSX.Element {
  const thickness = props.thicknessPx ?? 4;
  const primary = props.primaryId ?? null;
  const selected = props.selectedIds ?? null;
  const outlineOnly = props.outlineOnly ?? false;
  const tint = props.tint ?? null;
  const opacity = props.opacity ?? 1;

  const nodes: JSX.Element[] = [];
  for (const [id, frame] of props.frames) {
    const head = props.worldToScreen(frame.ox, frame.oy);
    const tip = props.worldToScreen(frame.tx, frame.ty);
    if (outlineOnly) {
      nodes.push(
        <BoneWireShape
          key={id}
          hx={head[0]}
          hy={head[1]}
          tx={tip[0]}
          ty={tip[1]}
          thickness={thickness}
          stroke={tint ?? '#888'}
        />,
      );
    } else {
      const isPrimary = primary === id;
      const isSel = selected ? selected.has(id) : isPrimary;
      nodes.push(
        <BoneShape
          key={id}
          hx={head[0]}
          hy={head[1]}
          tx={tip[0]}
          ty={tip[1]}
          thickness={thickness}
          primary={isPrimary}
          selected={isSel}
        />,
      );
    }
  }
  return <g opacity={opacity}>{nodes}</g>;
}

interface BoneShapeProps {
  hx: number;
  hy: number;
  tx: number;
  ty: number;
  thickness: number;
  primary: boolean;
  selected: boolean;
}

function BoneShape(props: BoneShapeProps): JSX.Element {
  const dx = props.tx - props.hx;
  const dy = props.ty - props.hy;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) {
    // Zero-length bone — render as a small diamond at the head.
    return (
      <g>
        <circle cx={props.hx} cy={props.hy} r={props.thickness} fill={props.primary ? '#ffd24a' : props.selected ? '#a8d4ff' : '#bcbcbc'} stroke="#000" strokeWidth={0.5} />
      </g>
    );
  }
  const nx = -dy / len;
  const ny = dx / len;
  // Pyramid: head, +mid, tip, -mid (closed quad).
  const mx = props.hx + dx * 0.18;
  const my = props.hy + dy * 0.18;
  const lx = mx + nx * props.thickness;
  const ly = my + ny * props.thickness;
  const rx = mx - nx * props.thickness;
  const ry = my - ny * props.thickness;
  const fill = props.primary
    ? 'rgba(255, 210, 74, 0.8)'
    : props.selected
      ? 'rgba(168, 212, 255, 0.65)'
      : 'rgba(190, 190, 190, 0.45)';
  const stroke = props.primary ? '#ffae00' : props.selected ? '#3aa0ff' : '#222';
  return (
    <g>
      <polygon
        points={`${props.hx},${props.hy} ${lx},${ly} ${props.tx},${props.ty} ${rx},${ry}`}
        fill={fill}
        stroke={stroke}
        strokeWidth={1}
        strokeLinejoin="round"
      />
      <circle cx={props.hx} cy={props.hy} r={3} fill="#fff" stroke="#000" strokeWidth={0.5} />
      <circle cx={props.tx} cy={props.ty} r={2.5} fill={props.primary ? '#ffd24a' : '#ddd'} stroke="#000" strokeWidth={0.5} />
    </g>
  );
}

interface BoneWireShapeProps {
  hx: number;
  hy: number;
  tx: number;
  ty: number;
  thickness: number;
  stroke: string;
}

/**
 * Outlined-only bone — used for onion-skin ghosts. Same pyramid silhouette
 * as `BoneShape` but with `fill="none"`, no head/tip caps, and a single
 * stroke color (the tint) so the whole layer can sit at low opacity
 * without losing legibility.
 */
function BoneWireShape(props: BoneWireShapeProps): JSX.Element {
  const dx = props.tx - props.hx;
  const dy = props.ty - props.hy;
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) {
    return (
      <circle
        cx={props.hx}
        cy={props.hy}
        r={props.thickness}
        fill="none"
        stroke={props.stroke}
        strokeWidth={1}
      />
    );
  }
  const nx = -dy / len;
  const ny = dx / len;
  const mx = props.hx + dx * 0.18;
  const my = props.hy + dy * 0.18;
  const lx = mx + nx * props.thickness;
  const ly = my + ny * props.thickness;
  const rx = mx - nx * props.thickness;
  const ry = my - ny * props.thickness;
  return (
    <polygon
      points={`${props.hx},${props.hy} ${lx},${ly} ${props.tx},${props.ty} ${rx},${ry}`}
      fill="none"
      stroke={props.stroke}
      strokeWidth={1}
      strokeLinejoin="round"
    />
  );
}
