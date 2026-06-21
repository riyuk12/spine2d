/**
 * MeshOverlay — draws a mesh's wireframe and vertices as SVG.
 *
 * Used by the Mesh tool and (read-only) by the Select tool when a mesh is
 * highlighted in the inspector. All vertex positions are projected to
 * CSS-pixel overlay space via `worldToScreen`.
 */

import type { JSX } from 'react';

export interface MeshOverlayProps {
  /** Interleaved [x0,y0,x1,y1,...] world-space vertex positions. */
  vertices: ReadonlyArray<number>;
  /** Triangle indices (length is a multiple of 3). */
  indices: ReadonlyArray<number>;
  /** Optional outline edge indices (closed loop). */
  edges?: ReadonlyArray<number>;
  worldToScreen: (wx: number, wy: number) => readonly [number, number];
  selectedVertices?: ReadonlySet<number>;
  /** Optional per-vertex weights heatmap value 0..1 (red-yellow gradient). */
  heatmap?: ReadonlyArray<number>;
  /** Vertex radius in CSS pixels. */
  vertexRadius?: number;
  showWireframe?: boolean;
}

export function MeshOverlay(props: MeshOverlayProps): JSX.Element {
  const r = props.vertexRadius ?? 3;
  const showWire = props.showWireframe ?? true;
  const selected = props.selectedVertices ?? null;
  const heat = props.heatmap;

  const projected: [number, number][] = [];
  for (let i = 0; i + 1 < props.vertices.length; i += 2) {
    const p = props.worldToScreen(props.vertices[i]!, props.vertices[i + 1]!);
    projected.push([p[0], p[1]]);
  }

  const triangleLines: JSX.Element[] = [];
  if (showWire) {
    for (let i = 0; i + 2 < props.indices.length; i += 3) {
      const a = projected[props.indices[i]!];
      const b = projected[props.indices[i + 1]!];
      const c = projected[props.indices[i + 2]!];
      if (!a || !b || !c) continue;
      triangleLines.push(
        <polygon
          key={`tri-${i}`}
          points={`${a[0]},${a[1]} ${b[0]},${b[1]} ${c[0]},${c[1]}`}
          fill="rgba(120, 180, 255, 0.05)"
          stroke="rgba(120, 180, 255, 0.55)"
          strokeWidth={0.75}
        />,
      );
    }
  }

  const edgeLines: JSX.Element[] = [];
  if (props.edges) {
    for (let i = 0; i < props.edges.length; i++) {
      const a = projected[props.edges[i]!];
      const b = projected[props.edges[(i + 1) % props.edges.length]!];
      if (!a || !b) continue;
      edgeLines.push(
        <line
          key={`edge-${i}`}
          x1={a[0]}
          y1={a[1]}
          x2={b[0]}
          y2={b[1]}
          stroke="rgba(255, 215, 0, 0.85)"
          strokeWidth={1.5}
        />,
      );
    }
  }

  const verts: JSX.Element[] = [];
  for (let i = 0; i < projected.length; i++) {
    const p = projected[i]!;
    const sel = selected ? selected.has(i) : false;
    const h = heat ? heat[i] : undefined;
    let fill = sel ? '#ffae00' : '#cfd8ff';
    if (h !== undefined) fill = weightHeatColor(h);
    verts.push(
      <circle
        key={`v-${i}`}
        cx={p[0]}
        cy={p[1]}
        r={sel ? r + 1 : r}
        fill={fill}
        stroke="#101820"
        strokeWidth={0.75}
      />,
    );
  }

  return (
    <g>
      {triangleLines}
      {edgeLines}
      {verts}
    </g>
  );
}

/**
 * Map a 0..1 weight value to a red-yellow heatmap colour (matches the
 * Weight tool brush HUD).
 */
export function weightHeatColor(w: number): string {
  const c = Math.max(0, Math.min(1, w));
  // 0 -> dim red, 1 -> bright yellow
  const r = Math.round(140 + 115 * c);
  const g = Math.round(40 + 195 * c);
  const b = 40;
  return `rgb(${r},${g},${b})`;
}
