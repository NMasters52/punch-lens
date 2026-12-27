import type { MarkColor, PhotoMark } from '../types/walk';

export type RgbTuple = readonly [number, number, number];

export type MarkColorPalette = {
  label: string;
  strokeHex: string;
  haloHex: string;
  strokeRgb: RgbTuple;
  haloRgb: RgbTuple;
  pillFillHex: string;
  pillFillRgb: RgbTuple;
  pillTextHex: string;
  pillTextRgb: RgbTuple;
  pillBorderHex: string;
  pillBorderRgb: RgbTuple;
};

export const MARK_COLORS: readonly MarkColor[] = ['red', 'yellow', 'white', 'black'];

export const MARK_COLOR_PALETTE: Record<MarkColor, MarkColorPalette> = {
  red: {
    label: 'Red',
    strokeHex: '#ef4444',
    haloHex: '#ffffff',
    strokeRgb: [239 / 255, 68 / 255, 68 / 255],
    haloRgb: [1, 1, 1],
    pillFillHex: '#dc2626',
    pillFillRgb: [220 / 255, 38 / 255, 38 / 255],
    pillTextHex: '#ffffff',
    pillTextRgb: [1, 1, 1],
    pillBorderHex: '#ffffff',
    pillBorderRgb: [1, 1, 1],
  },
  yellow: {
    label: 'Yellow',
    strokeHex: '#facc15',
    haloHex: '#111111',
    strokeRgb: [250 / 255, 204 / 255, 21 / 255],
    haloRgb: [17 / 255, 17 / 255, 17 / 255],
    pillFillHex: '#facc15',
    pillFillRgb: [250 / 255, 204 / 255, 21 / 255],
    pillTextHex: '#111111',
    pillTextRgb: [17 / 255, 17 / 255, 17 / 255],
    pillBorderHex: '#111111',
    pillBorderRgb: [17 / 255, 17 / 255, 17 / 255],
  },
  white: {
    label: 'White',
    strokeHex: '#ffffff',
    haloHex: '#111111',
    strokeRgb: [1, 1, 1],
    haloRgb: [17 / 255, 17 / 255, 17 / 255],
    pillFillHex: '#ffffff',
    pillFillRgb: [1, 1, 1],
    pillTextHex: '#111111',
    pillTextRgb: [17 / 255, 17 / 255, 17 / 255],
    pillBorderHex: '#111111',
    pillBorderRgb: [17 / 255, 17 / 255, 17 / 255],
  },
  black: {
    label: 'Black',
    strokeHex: '#111111',
    haloHex: '#ffffff',
    strokeRgb: [17 / 255, 17 / 255, 17 / 255],
    haloRgb: [1, 1, 1],
    pillFillHex: '#111111',
    pillFillRgb: [17 / 255, 17 / 255, 17 / 255],
    pillTextHex: '#ffffff',
    pillTextRgb: [1, 1, 1],
    pillBorderHex: '#ffffff',
    pillBorderRgb: [1, 1, 1],
  },
};

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function markStrokeMetrics(width: number, height: number) {
  const minDim = Math.max(1, Math.min(width, height));
  const strokeWidth = Math.max(minDim * 0.012, 1.2);
  const haloWidth = strokeWidth * 1.9;
  const arrowHeadLength = Math.max(minDim * 0.055, strokeWidth * 3.5);
  const arrowHeadHalfWidth = arrowHeadLength * 0.45;
  const fontSize = Math.max(minDim * 0.048, 5.5);
  return { strokeWidth, haloWidth, arrowHeadLength, arrowHeadHalfWidth, fontSize };
}

export type ArrowGeometry = {
  shaftEndX: number;
  shaftEndY: number;
  tipX: number;
  tipY: number;
  leftX: number;
  leftY: number;
  rightX: number;
  rightY: number;
};

/** Compute shaft endpoint and arrowhead triangle vertices in any 2D coordinate
 *  system (works identically in SVG Y-down and PDF Y-up coordinates). */
export function computeArrowGeometry(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  maxHeadLength: number,
  maxHeadHalfWidth: number,
): ArrowGeometry | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return null;

  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  const headLength = Math.min(maxHeadLength, len * 0.48);
  const scale = maxHeadLength > 0 ? headLength / maxHeadLength : 1;
  const halfWidth = maxHeadHalfWidth * scale;

  const baseX = x2 - ux * headLength;
  const baseY = y2 - uy * headLength;
  const shaftEndX = x2 - ux * (headLength * 0.65);
  const shaftEndY = y2 - uy * (headLength * 0.65);

  return {
    shaftEndX,
    shaftEndY,
    tipX: x2,
    tipY: y2,
    leftX: baseX + px * halfWidth,
    leftY: baseY + py * halfWidth,
    rightX: baseX - px * halfWidth,
    rightY: baseY - py * halfWidth,
  };
}

export function translateMark(mark: PhotoMark, dx: number, dy: number): PhotoMark {
  switch (mark.kind) {
    case 'line':
    case 'arrow': {
      const minX = Math.min(mark.x1, mark.x2);
      const maxX = Math.max(mark.x1, mark.x2);
      const minY = Math.min(mark.y1, mark.y2);
      const maxY = Math.max(mark.y1, mark.y2);
      const clampedDx = Math.min(1 - maxX, Math.max(-minX, dx));
      const clampedDy = Math.min(1 - maxY, Math.max(-minY, dy));
      return {
        ...mark,
        x1: clamp01(mark.x1 + clampedDx),
        y1: clamp01(mark.y1 + clampedDy),
        x2: clamp01(mark.x2 + clampedDx),
        y2: clamp01(mark.y2 + clampedDy),
      };
    }
    case 'circle':
      return {
        ...mark,
        cx: clamp01(mark.cx + dx),
        cy: clamp01(mark.cy + dy),
      };
    case 'text':
      return {
        ...mark,
        x: clamp01(mark.x + dx),
        y: clamp01(mark.y + dy),
      };
  }
}

function pointToSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** Hit-test normalized (0..1) pointer coordinates against marks from top to bottom. */
export function hitTestMarks(marks: readonly PhotoMark[], nx: number, ny: number): string | null {
  const tolerance = 0.045;
  for (let i = marks.length - 1; i >= 0; i--) {
    const mark = marks[i]!;
    if (mark.kind === 'line' || mark.kind === 'arrow') {
      if (pointToSegmentDistance(nx, ny, mark.x1, mark.y1, mark.x2, mark.y2) <= tolerance) {
        return mark.id;
      }
    } else if (mark.kind === 'circle') {
      const rx = Math.max(mark.rx, 0.01);
      const ry = Math.max(mark.ry, 0.01);
      const normDist = Math.hypot((nx - mark.cx) / rx, (ny - mark.cy) / ry);
      // Match near the perimeter or inside small circles.
      if (Math.abs(normDist - 1) <= 0.35 || (normDist <= 1 && Math.min(rx, ry) < 0.08)) {
        return mark.id;
      }
    } else if (mark.kind === 'text') {
      const approxHalfW = Math.min(0.45, Math.max(0.08, mark.text.length * 0.016));
      const approxHalfH = 0.05;
      if (Math.abs(nx - mark.x) <= approxHalfW && Math.abs(ny - mark.y) <= approxHalfH) {
        return mark.id;
      }
    }
  }
  return null;
}

export function cloneMarks(marks?: readonly PhotoMark[]): PhotoMark[] | undefined {
  if (!marks || marks.length === 0) return undefined;
  return marks.map((m) => ({ ...m }));
}
