/**
 * Draws the skeleton on a 2D canvas using world-space coordinates.
 * Line widths and handle sizes are divided by viewport.zoom so they
 * stay the same size in screen pixels regardless of zoom level.
 */
export class BoneGizmo2D {
  draw(ctx, hierarchy, viewport, selectedBoneId) {
    if (!hierarchy.nodes.size) return;

    ctx.save();
    viewport.setTransformCtx(ctx);
    const z = viewport.zoom;

    for (const node of hierarchy.nodes.values()) {
      const origin = node.worldOrigin();
      const tip    = node.worldTip();
      const isSel  = node.id === selectedBoneId;

      // Bone body line
      ctx.strokeStyle = isSel ? '#e8c47a' : 'rgba(220,220,220,0.7)';
      ctx.lineWidth   = (isSel ? 2 : 1.5) / z;
      ctx.beginPath();
      ctx.moveTo(origin.x, origin.y);
      ctx.lineTo(tip.x, tip.y);
      ctx.stroke();

      // Origin dot
      ctx.fillStyle = isSel ? '#e8c47a' : '#aaa';
      ctx.beginPath();
      ctx.arc(origin.x, origin.y, 4 / z, 0, Math.PI * 2);
      ctx.fill();

      // Tip diamond (Blender-style)
      this._drawDiamond(ctx, tip.x, tip.y, 5 / z, isSel ? '#e8c47a' : '#888');

      // IK target indicator (cross + circle at origin of IK-driving bone)
      if (node.ikTargetBoneId) {
        this._drawIKMarker(ctx, origin.x, origin.y, 8 / z, 1.5 / z);
      }

      // Label (only at higher zoom levels)
      if (z > 0.4) {
        ctx.font      = `${12 / z}px sans-serif`;
        ctx.fillStyle = isSel ? '#e8c47a' : 'rgba(200,200,200,0.6)';
        ctx.fillText(node.name, tip.x + 6 / z, tip.y);
      }
    }

    ctx.restore();
  }

  _drawDiamond(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
    ctx.fill();
  }

  _drawIKMarker(ctx, x, y, r, lw) {
    ctx.strokeStyle = 'rgba(255, 180, 50, 0.9)';
    ctx.lineWidth   = lw;
    ctx.beginPath();
    ctx.moveTo(x - r, y); ctx.lineTo(x + r, y);
    ctx.moveTo(x, y - r); ctx.lineTo(x, y + r);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.6, 0, Math.PI * 2);
    ctx.stroke();
  }
}
