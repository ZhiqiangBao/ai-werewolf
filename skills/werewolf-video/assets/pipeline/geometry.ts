import type { VideoLayout } from './production-settings';

// Keep the offline renderer usable when bootstrapped into a checkout with an older web UI.
export function seatPosition(index: number, count: number) {
  const twelve = [-80, -55, -22, 22, 55, 80, 100, 125, 158, 202, 235, 260];
  const degrees = count === 12 ? twelve[index] : -90 + 360 * (index + .5) / Math.max(1, count);
  const angle = degrees * Math.PI / 180;
  return { cos: Math.cos(angle), sin: Math.sin(angle) };
}

const classicGeometry = {
  layout: 'legacy' as const,
  topBar: { x: 28, y: 25, width: 1864, height: 80 },
  tablePanel: { x: 28, y: 126, width: 1375, height: 799 },
  tableCenter: { cx: 714, cy: 520, rx: 565, ry: 292, tableWidth: 1042 },
  rightPanel: { x: 1430, y: 126, width: 462, height: 799 },
  subtitle: {
    panel: { x: 28, y: 942, width: 1864, height: 111 },
    avatar: { x: 50, y: 956, size: 84 },
    identity: { x: 152, titleY: 980, nameY: 1017, width: 252 },
    divider: { x: 426, y: 961, height: 73 },
    caption: { x: 454, y: 956, width: 1410, height: 83, centerX: 1159, centerY: 998 },
    fontSize: 36,
  },
  footerY: 1071,
};
const reportGeometry = {
  layout: 'war-report' as const,
  topBar: { x: 14, y: 8, width: 1892, height: 66 },
  tablePanel: { x: 12, y: 84, width: 1508, height: 984 },
  tableCenter: { cx: 766, cy: 535, rx: 646, ry: 352, tableWidth: 1270 },
  rightPanel: { x: 1534, y: 84, width: 372, height: 984 },
  subtitle: {
    caption: { x: 328, y: 455, width: 876, height: 168, centerX: 766, centerY: 539 },
    fontSize: 62,
  },
  footerY: 1072,
};

export function landscapeLayout(layout?: 'legacy'): typeof classicGeometry;
export function landscapeLayout(layout: 'war-report'): typeof reportGeometry;
export function landscapeLayout(layout: VideoLayout): typeof reportGeometry | typeof classicGeometry;
export function landscapeLayout(layout: VideoLayout = 'legacy') {
  return layout === 'war-report' ? reportGeometry : classicGeometry;
}

export function landscapeSeatAnchor(index: number, count: number, layout: VideoLayout = 'legacy') {
  const { cos, sin } = seatPosition(index, count);
  const { cx, cy, rx, ry } = landscapeLayout(layout).tableCenter;
  const x = cx + cos * rx;
  const y = cy + sin * ry + (sin < -.7 ? (layout === 'war-report' ? -6 : -12) : (layout === 'war-report' ? 6 : 10));
  const size = layout === 'war-report' ? 146 : 116;
  return { x, y, left: x - size / 2, top: y - size / 2 - 2, size, cos, sin };
}

export function tableCaptionY(speech: boolean) {
  return speech ? landscapeLayout('war-report').subtitle.caption.centerY : 683;
}

export function voteCardLayout(rowCount: number, layout: VideoLayout = 'legacy') {
  const cy = landscapeLayout(layout).tableCenter.cy;
  if (layout === 'war-report') {
    const compact = rowCount > 4;
    const rows = compact ? Math.ceil(rowCount / 2) : Math.max(1, rowCount);
    const width = compact ? 720 : 600;
    const height = 86 + rows * (compact ? 41 : 48);
    const x = landscapeLayout('war-report').tableCenter.cx - width / 2;
    const y = 593 - height;
    return { x, y, width, height, waveY: y + height + 10, compact };
  }
  const rows = Math.max(1, Math.min(4, rowCount));
  const height = 112 + rows * 52;
  return { x: 509, y: cy - height / 2, width: 410, height, waveY: cy + height / 2 + 12, compact: false };
}

// Legacy export kept for existing callers/tests.
export const subtitleLayout = landscapeLayout('legacy').subtitle;
