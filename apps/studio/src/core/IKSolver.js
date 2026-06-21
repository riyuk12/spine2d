import { DEBUG, mat3Summary } from '../utils/debug.js';
import { Mat3 } from '../math/Mat3.js';

/**
 * IK solvers for studio.
 *
 *   - `solve2BoneIK`  — analytic law-of-cosines for parent → effector chains.
 *   - `solveFabrik`   — FABRIK iterations for chains of length >= 2 (used
 *                       primarily for length >= 3 where the analytic solver
 *                       doesn't apply).
 *   - `solveIK`       — dispatcher; picks one based on `effectorNode.ikChainLength`.
 *
 * Both solvers operate against `BoneHierarchy` and write back to each chain
 * bone's `localTransform.rotation`. Call BEFORE `hierarchy.updateAll()` each
 * frame so the chain's world matrices reflect the solve.
 *
 * mmp's "bone up axis at rotation=0 maps to local +Y" convention is honoured —
 * world rotations therefore subtract `π/2` when converting from a segment
 * direction (`atan2(dy, dx)`) back to a local rotation.
 */

// ────────────────────────────────────────────────────────────────────────────
// 2-bone analytic
// ────────────────────────────────────────────────────────────────────────────

export function solve2BoneIK(hierarchy, effectorNode) {
  if (!effectorNode.ikTargetBoneId) return;

  const ikTargetNode = hierarchy.getBone(effectorNode.ikTargetBoneId);
  if (!ikTargetNode) return;

  const parentNode = hierarchy.getParentNode(effectorNode.id);
  if (!parentNode) return;

  const rootPos = parentNode.worldOrigin();
  const targetPos = ikTargetNode.worldOrigin();

  const L1 = parentNode.length;
  const L2 = effectorNode.length;

  const dx = targetPos.x - rootPos.x;
  const dy = targetPos.y - rootPos.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.001) return;

  const d = Math.min(dist, L1 + L2 - 0.001);
  const cosA = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const alpha = Math.acos(cosA);
  const targetAngle = Math.atan2(dy, dx);
  const elbowAngle = targetAngle - alpha * (effectorNode.ikBendDir ?? 1);

  const elbowX = rootPos.x + Math.cos(elbowAngle) * L1;
  const elbowY = rootPos.y + Math.sin(elbowAngle) * L1;

  const parentWorldRot = elbowAngle - Math.PI / 2;
  const effectorWorldRot = Math.atan2(targetPos.y - elbowY, targetPos.x - elbowX) - Math.PI / 2;

  const grandparent = hierarchy.getParentNode(parentNode.id);
  const grandparentWorldRot = grandparent ? grandparent.worldRotation() : 0;

  if (DEBUG.enabled) {
    const _logIKWrite = (node, newRotation, parentWorldMatrix) => {
      const localBefore = { ...node.localTransform };
      const worldBefore = new Float32Array(node.worldMatrix);
      const localAfter = { ...localBefore, rotation: newRotation };
      const t = localAfter;
      const worldAfter = Mat3.multiply(
        parentWorldMatrix,
        Mat3.fromTRS(t.x, t.y, t.rotation, t.scaleX, t.scaleY),
      );
      const fmt = (x) => Number(x).toFixed(4);
      const fmtTRS = (tt) =>
        `{x:${fmt(tt.x)},y:${fmt(tt.y)},rot:${fmt(tt.rotation)},sx:${fmt(tt.scaleX)},sy:${fmt(tt.scaleY)}}`;
      console.log(`[mmp:pose] bone=${node.name} localBefore=${fmtTRS(localBefore)} localAfter=${fmtTRS(localAfter)}`);
      console.log(`[mmp:pose-world] worldBefore=${mat3Summary(worldBefore)} worldAfter=${mat3Summary(worldAfter)}`);
    };
    const grandparentNode = hierarchy.getParentNode(parentNode.id);
    const grandparentWorld = grandparentNode ? grandparentNode.worldMatrix : Mat3.identity();
    _logIKWrite(parentNode, parentWorldRot - grandparentWorldRot, grandparentWorld);
    _logIKWrite(effectorNode, effectorWorldRot - parentWorldRot, parentNode.worldMatrix);
  }

  parentNode.localTransform.rotation = parentWorldRot - grandparentWorldRot;
  effectorNode.localTransform.rotation = effectorWorldRot - parentWorldRot;
}

// ────────────────────────────────────────────────────────────────────────────
// FABRIK
// ────────────────────────────────────────────────────────────────────────────

// Module-level scratch reused across calls to keep the iteration loop
// allocation-free. Grown geometrically as chains get longer.
let _scratchPositions = new Float32Array(0);
let _scratchLengths = new Float32Array(0);

function ensureFloat32(buf, size) {
  if (buf.length >= size) return buf;
  let next = buf.length === 0 ? 8 : buf.length;
  while (next < size) next *= 2;
  return new Float32Array(next);
}

/**
 * FABRIK (Forward And Backward Reaching IK) for chains of length >= 2.
 *
 * `effectorNode` is the chain tip. We walk `ikChainLength` parents up to
 * find the chain root. The chain root's parent is treated as a fixed
 * anchor; its world rotation seeds the local-rotation conversion when we
 * write the solved angles back.
 *
 * Mutates `localTransform.rotation` of every chain bone. Caller is
 * responsible for `hierarchy.updateAll()` afterwards.
 */
export function solveFabrik(hierarchy, effectorNode, iterations = 10, tolerance = 1e-3) {
  if (!effectorNode.ikTargetBoneId) return;
  const chainLen = effectorNode.ikChainLength ?? 2;
  if (chainLen < 2) return;

  // Build the chain root-first by walking up `chainLen - 1` parents.
  const chain = [effectorNode];
  let cursor = effectorNode;
  for (let i = 1; i < chainLen; i++) {
    cursor = hierarchy.getParentNode(cursor.id);
    if (!cursor) return; // chain too short
    chain.unshift(cursor);
  }
  const m = chain.length;

  const ikTargetNode = hierarchy.getBone(effectorNode.ikTargetBoneId);
  if (!ikTargetNode) return;
  const target = ikTargetNode.worldOrigin();

  // Seed joint positions + lengths.
  const positions = ensureFloat32(_scratchPositions, (m + 1) * 2);
  _scratchPositions = positions;
  const lengths = ensureFloat32(_scratchLengths, m);
  _scratchLengths = lengths;

  for (let i = 0; i < m; i++) {
    const o = chain[i].worldOrigin();
    positions[i * 2] = o.x;
    positions[i * 2 + 1] = o.y;
    lengths[i] = chain[i].length;
  }
  const lastTip = chain[m - 1].worldTip();
  positions[m * 2] = lastTip.x;
  positions[m * 2 + 1] = lastTip.y;

  const rootX = positions[0];
  const rootY = positions[1];
  let totalLen = 0;
  for (let i = 0; i < m; i++) totalLen += lengths[i];

  const dxT = target.x - rootX;
  const dyT = target.y - rootY;
  const distT = Math.hypot(dxT, dyT);

  if (distT > totalLen) {
    // Target unreachable — fully stretch along the line root → target.
    const inv = distT > 0 ? 1 / distT : 0;
    const ux = dxT * inv;
    const uy = dyT * inv;
    let cx = rootX, cy = rootY;
    for (let i = 0; i < m; i++) {
      cx += ux * lengths[i];
      cy += uy * lengths[i];
      positions[(i + 1) * 2] = cx;
      positions[(i + 1) * 2 + 1] = cy;
    }
  } else {
    for (let iter = 0; iter < iterations; iter++) {
      // Backward pass: pin tip to target, walk back toward root.
      positions[m * 2] = target.x;
      positions[m * 2 + 1] = target.y;
      for (let i = m - 1; i >= 0; i--) {
        const nx = positions[(i + 1) * 2];
        const ny = positions[(i + 1) * 2 + 1];
        const cx = positions[i * 2];
        const cy = positions[i * 2 + 1];
        const ex = cx - nx;
        const ey = cy - ny;
        const d = Math.hypot(ex, ey);
        const k = d > 1e-12 ? lengths[i] / d : 0;
        positions[i * 2] = nx + ex * k;
        positions[i * 2 + 1] = ny + ey * k;
      }
      // Forward pass: pin root, walk back out to tip.
      positions[0] = rootX;
      positions[1] = rootY;
      for (let i = 0; i < m; i++) {
        const cx = positions[i * 2];
        const cy = positions[i * 2 + 1];
        const nx = positions[(i + 1) * 2];
        const ny = positions[(i + 1) * 2 + 1];
        const ex = nx - cx;
        const ey = ny - cy;
        const d = Math.hypot(ex, ey);
        const k = d > 1e-12 ? lengths[i] / d : 0;
        positions[(i + 1) * 2] = cx + ex * k;
        positions[(i + 1) * 2 + 1] = cy + ey * k;
      }
      const tipX = positions[m * 2];
      const tipY = positions[m * 2 + 1];
      if (Math.hypot(tipX - target.x, tipY - target.y) <= tolerance) break;
    }
  }

  // Convert solved joint positions back to local rotations.
  // The chain root's parent (if any) provides the anchor world rotation;
  // mmp's "+Y is up at rot=0" convention means we subtract π/2 from the
  // segment direction.
  const anchor = hierarchy.getParentNode(chain[0].id);
  let parentWorldRot = anchor ? anchor.worldRotation() : 0;

  for (let i = 0; i < m; i++) {
    const cx = positions[i * 2];
    const cy = positions[i * 2 + 1];
    const nx = positions[(i + 1) * 2];
    const ny = positions[(i + 1) * 2 + 1];
    const worldRot = Math.atan2(ny - cy, nx - cx) - Math.PI / 2;
    chain[i].localTransform.rotation = worldRot - parentWorldRot;
    parentWorldRot = worldRot;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Dispatcher
// ────────────────────────────────────────────────────────────────────────────

/**
 * Pick the right solver for an effector. Defaults to 2-bone analytic; any
 * `ikChainLength >= 3` routes through FABRIK.
 */
export function solveIK(hierarchy, effectorNode) {
  const len = effectorNode.ikChainLength ?? 2;
  if (len === 2) {
    solve2BoneIK(hierarchy, effectorNode);
  } else if (len >= 3) {
    solveFabrik(hierarchy, effectorNode);
  }
}
