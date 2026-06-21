/**
 * Blender-style transform gizmo.
 *
 *   G — grab/translate (with optional X/Y axis constraint)
 *   R — rotate (around gizmo origin)
 *   S — scale  (with optional X/Y axis constraint)
 *
 * The gizmo is rendered as SVG on the overlay layer above the WebGPU
 * canvas. All coordinates passed in are in CSS pixels (overlay space).
 */

import type { JSX } from 'react';
import type { GizmoHandle } from '../hit-test.js';

export type GizmoMode = 'idle' | 'translate' | 'rotate' | 'scale';
export type GizmoAxis = 'free' | 'x' | 'y';

export interface TransformGizmoProps {
  /** Center of the gizmo in CSS pixels. */
  x: number;
  y: number;
  /** Length of the axis handles in CSS pixels. */
  size?: number;
  /** Current interactive mode (drives axis-line emphasis + numeric overlay). */
  mode?: GizmoMode;
  axis?: GizmoAxis;
  /** Optional rotation in radians (for the rotate handle preview). */
  rotation?: number;
  /** Optional handle that's currently hovered or being dragged. */
  activeHandle?: GizmoHandle | null;
  /** Numeric value displayed alongside the gizmo while dragging. */
  numericLabel?: string | null;
}

const HANDLE_X = '#ff5a5a';
const HANDLE_Y = '#5cd35c';
const HANDLE_U = '#f0c040';
const HANDLE_RING = '#a0a0ff';

export function TransformGizmo(props: TransformGizmoProps): JSX.Element {
  const size = props.size ?? 56;
  const mode: GizmoMode = props.mode ?? 'idle';
  const axis: GizmoAxis = props.axis ?? 'free';
  const active = props.activeHandle ?? null;

  const xActive = active === 'translate-x' || (mode === 'translate' && axis === 'x');
  const yActive = active === 'translate-y' || (mode === 'translate' && axis === 'y');
  const rotActive = active === 'rotate' || mode === 'rotate';

  // SVG y grows downward — flip the y axis line so "up" matches world.
  return (
    <g pointerEvents="none">
      {/* Rotate ring */}
      <circle
        cx={props.x}
        cy={props.y}
        r={size}
        fill="none"
        stroke={HANDLE_RING}
        strokeOpacity={rotActive ? 0.95 : 0.45}
        strokeWidth={rotActive ? 2 : 1}
        strokeDasharray={rotActive ? undefined : '3 4'}
      />
      {/* X axis */}
      <line
        x1={props.x}
        y1={props.y}
        x2={props.x + size}
        y2={props.y}
        stroke={HANDLE_X}
        strokeWidth={xActive ? 3 : 2}
        strokeLinecap="round"
      />
      <polygon
        points={`${props.x + size},${props.y - 5} ${props.x + size + 10},${props.y} ${props.x + size},${props.y + 5}`}
        fill={HANDLE_X}
      />
      {/* Y axis (visually pointing up = -y in SVG) */}
      <line
        x1={props.x}
        y1={props.y}
        x2={props.x}
        y2={props.y - size}
        stroke={HANDLE_Y}
        strokeWidth={yActive ? 3 : 2}
        strokeLinecap="round"
      />
      <polygon
        points={`${props.x - 5},${props.y - size} ${props.x},${props.y - size - 10} ${props.x + 5},${props.y - size}`}
        fill={HANDLE_Y}
      />
      {/* Uniform translate square */}
      <rect
        x={props.x - 5}
        y={props.y - 5}
        width={10}
        height={10}
        fill={HANDLE_U}
        opacity={active === 'translate' ? 1 : 0.75}
      />
      {props.numericLabel != null && (
        <text
          x={props.x + 8}
          y={props.y - 8}
          fill="#fff"
          fontFamily="ui-monospace, monospace"
          fontSize={11}
          stroke="#000"
          strokeWidth={3}
          paintOrder="stroke"
        >
          {props.numericLabel}
        </text>
      )}
    </g>
  );
}
