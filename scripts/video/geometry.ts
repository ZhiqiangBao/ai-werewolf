import type { VideoLayout } from './production-settings';

// Keep the offline renderer usable when bootstrapped into a checkout with an older web UI.
export function seatPosition(index: number, count: number) {
  const twelve = [-80, -55, -22, 22, 55, 80, 100, 125, 158, 202, 235, 260];
  const degrees = count === 12 ? twelve[index] : -90 + 360 * (index + .5) / Math.max(1, count);
  const angle = degrees * Math.PI / 180;
  return { cos: Math.cos(angle), sin: Math.sin(angle) };
}

export function landscapeLayout(layout: VideoLayout = 'legacy') {
  if (layout === 'legacy') {
    return {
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
  }
  return {
    layout: 'war-report' as const,
    topBar: { x: 28, y: 18, width: 1864, height: 74 },
    tablePanel: { x: 28, y: 106, width: 1375, height: 780 },
    tableCenter: { cx: 714, cy: 486, rx: 556, ry: 258, tableWidth: 990 },
    rightPanel: { x: 1430, y: 106, width: 462, height: 780 },
    subtitle: {
      panel: { x: 28, y: 900, width: 1864, height: 160 },
      avatar: { x: 48, y: 924, size: 92 },
      identity: { x: 156, titleY: 940, nameY: 978, metaY: 1016, width: 250 },
      divider: { x: 422, y: 922, height: 116 },
      caption: { x: 444, y: 908, width: 1424, height: 144, centerX: 1156, centerY: 980 },
      fontSize: 54,
    },
    footerY: 1072,
  };
}

export function landscapeSeatAnchor(index: number, count: number, layout: VideoLayout = 'legacy') {
  const { cos, sin } = seatPosition(index, count);
  const { cx, cy, rx, ry } = landscapeLayout(layout).tableCenter;
  const x = cx + cos * rx;
  const y = cy + sin * ry + (sin < -.7 ? (layout === 'war-report' ? -6 : -12) : (layout === 'war-report' ? 6 : 10));
  return { x, y, left: x - 58, top: y - 60, cos, sin };
}

export function voteCardLayout(rowCount: number, layout: VideoLayout = 'legacy') {
  const cy = landscapeLayout(layout).tableCenter.cy;
  if (layout === 'war-report') {
    const compact = rowCount > 4;
    const rows = compact ? Math.ceil(Math.min(rowCount, 10) / 2) : Math.max(1, Math.min(4, rowCount));
    const width = compact ? 580 : 476;
    const height = (compact ? 118 : 124) + rows * (compact ? 58 : 54);
    const x = 714 - width / 2;
    const y = cy - height / 2 - 12;
    return { x, y, width, height, waveY: y + height + 10, compact };
  }
  const rows = Math.max(1, Math.min(4, rowCount));
  const height = 112 + rows * 52;
  return { x: 509, y: cy - height / 2, width: 410, height, waveY: cy + height / 2 + 12, compact: false };
}

// Legacy export kept for existing callers/tests.
export const subtitleLayout = landscapeLayout('legacy').subtitle;
