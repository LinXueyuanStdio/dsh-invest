export interface ScreenRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface GlobeBounds {
  readonly left?: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly tour?: ScreenRect;
  readonly obstacles: readonly ScreenRect[];
}

export interface GlobeFrame {
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
}

/** 以 HUD 和面板之间的留白取景，用户手动缩放独立保留在 GlobeView 中。 */
export function frameGlobe(width: number, height: number, bounds: GlobeBounds): GlobeFrame {
  const { left = 0, top, tour } = bounds;
  const right = bounds.right || width;
  const bottom = bounds.bottom || height;
  // 巡游卡在窄屏横跨底部，在宽屏只占右下角。按实际覆盖比例逐渐让位。
  const cover = tour ? Math.min(1, Math.max(0, (tour.w / width - .25) * 3)) : 0;
  const available = Math.max(0, bottom - top - (tour ? (bottom - tour.y) * cover : 0));
  const sheet = bottom < height;
  const cx = (left + right) / 2;
  const cy = top + (sheet ? Math.max(88, available / 2) : available / 2);
  // 面板展开到只剩窄缝时保留局部球面，避免地球缩成一个点。
  const radius = Math.min(
    Math.min(width, height) * .422,
    (right - left) * .445,
    Math.max(112, available * (sheet ? .46 : .45)),
  );
  return { cx, cy, radius };
}

/** 指数趋近让面板在动画途中反向或改变高度时仍然连续。 */
export function easeFrame(from: GlobeFrame, to: GlobeFrame, seconds: number): GlobeFrame {
  const dx = to.cx - from.cx;
  const dy = to.cy - from.cy;
  const dr = to.radius - from.radius;
  if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dr)) < .2) return to;
  const weight = 1 - Math.exp(-seconds * 18);
  return { cx: from.cx + dx * weight, cy: from.cy + dy * weight, radius: from.radius + dr * weight };
}
