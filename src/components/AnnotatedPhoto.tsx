import type { PhotoMark } from '../types/walk';
import {
  MARK_COLOR_PALETTE,
  clamp01,
  computeArrowGeometry,
  markStrokeMetrics,
} from '../lib/marks';

type MarkSvgLayerProps = {
  width: number;
  height: number;
  marks: readonly PhotoMark[];
  selectedMarkId?: string | null;
};

export function MarkSvgLayer({ width, height, marks, selectedMarkId }: MarkSvgLayerProps) {
  if (marks.length === 0) return null;
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const { strokeWidth, haloWidth, arrowHeadLength, arrowHeadHalfWidth, fontSize } =
    markStrokeMetrics(safeW, safeH);

  const toX = (nx: number) => clamp01(nx) * safeW;
  const toY = (ny: number) => clamp01(ny) * safeH;

  return (
    <svg
      viewBox={`0 0 ${safeW} ${safeH}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden"
    >
      {marks.map((mark) => {
        const palette = MARK_COLOR_PALETTE[mark.color] ?? MARK_COLOR_PALETTE.red;
        const selected = mark.id === selectedMarkId;

        if (mark.kind === 'line') {
          const x1 = toX(mark.x1);
          const y1 = toY(mark.y1);
          const x2 = toX(mark.x2);
          const y2 = toY(mark.y2);
          return (
            <g key={mark.id} data-mark-id={mark.id} data-mark-kind="line">
              {selected ? (
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="#38bdf8"
                  strokeWidth={haloWidth * 1.6}
                  strokeLinecap="round"
                  opacity={0.75}
                />
              ) : null}
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={palette.haloHex}
                strokeWidth={haloWidth}
                strokeLinecap="round"
              />
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={palette.strokeHex}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
              />
            </g>
          );
        }

        if (mark.kind === 'arrow') {
          const x1 = toX(mark.x1);
          const y1 = toY(mark.y1);
          const x2 = toX(mark.x2);
          const y2 = toY(mark.y2);
          const geom = computeArrowGeometry(x1, y1, x2, y2, arrowHeadLength, arrowHeadHalfWidth);
          if (!geom) return null;
          const haloGeom = computeArrowGeometry(
            x1,
            y1,
            x2,
            y2,
            arrowHeadLength + haloWidth * 0.5,
            arrowHeadHalfWidth + haloWidth * 0.4,
          );
          const headPoints = `${geom.tipX},${geom.tipY} ${geom.leftX},${geom.leftY} ${geom.rightX},${geom.rightY}`;
          const haloPoints = haloGeom
            ? `${haloGeom.tipX},${haloGeom.tipY} ${haloGeom.leftX},${haloGeom.leftY} ${haloGeom.rightX},${haloGeom.rightY}`
            : headPoints;
          return (
            <g key={mark.id} data-mark-id={mark.id} data-mark-kind="arrow">
              {selected ? (
                <>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={geom.shaftEndX}
                    y2={geom.shaftEndY}
                    stroke="#38bdf8"
                    strokeWidth={haloWidth * 1.6}
                    strokeLinecap="round"
                    opacity={0.75}
                  />
                  <polygon
                    points={haloPoints}
                    fill="#38bdf8"
                    stroke="#38bdf8"
                    strokeWidth={strokeWidth}
                    opacity={0.75}
                  />
                </>
              ) : null}
              <line
                x1={x1}
                y1={y1}
                x2={geom.shaftEndX}
                y2={geom.shaftEndY}
                stroke={palette.haloHex}
                strokeWidth={haloWidth}
                strokeLinecap="round"
              />
              <polygon points={haloPoints} fill={palette.haloHex} />
              <line
                x1={x1}
                y1={y1}
                x2={geom.shaftEndX}
                y2={geom.shaftEndY}
                stroke={palette.strokeHex}
                strokeWidth={strokeWidth}
                strokeLinecap="round"
              />
              <polygon points={headPoints} fill={palette.strokeHex} />
            </g>
          );
        }

        if (mark.kind === 'circle') {
          const cx = toX(mark.cx);
          const cy = toY(mark.cy);
          const rx = Math.max(0.5, mark.rx * safeW);
          const ry = Math.max(0.5, mark.ry * safeH);
          return (
            <g key={mark.id} data-mark-id={mark.id} data-mark-kind="circle">
              {selected ? (
                <ellipse
                  cx={cx}
                  cy={cy}
                  rx={rx}
                  ry={ry}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={haloWidth * 1.6}
                  opacity={0.75}
                />
              ) : null}
              <ellipse
                cx={cx}
                cy={cy}
                rx={rx}
                ry={ry}
                fill="none"
                stroke={palette.haloHex}
                strokeWidth={haloWidth}
              />
              <ellipse
                cx={cx}
                cy={cy}
                rx={rx}
                ry={ry}
                fill="none"
                stroke={palette.strokeHex}
                strokeWidth={strokeWidth}
              />
            </g>
          );
        }

        const label = mark.text.trim();
        if (!label) return null;
        const padX = fontSize * 0.45;
        const padY = fontSize * 0.25;
        const estCharW = fontSize * 0.6;
        const estTextW = Math.min(safeW - padX * 2 - 4, Math.max(fontSize, label.length * estCharW));
        const pillW = estTextW + padX * 2;
        const pillH = fontSize + padY * 2;
        const rawX = toX(mark.x) - pillW / 2;
        const rawY = toY(mark.y) - pillH / 2;
        const pillX = Math.max(1, Math.min(safeW - pillW - 1, rawX));
        const pillY = Math.max(1, Math.min(safeH - pillH - 1, rawY));

        return (
          <g key={mark.id} data-mark-id={mark.id} data-mark-kind="text">
            {selected ? (
              <rect
                x={pillX - strokeWidth * 0.6}
                y={pillY - strokeWidth * 0.6}
                width={pillW + strokeWidth * 1.2}
                height={pillH + strokeWidth * 1.2}
                rx={fontSize * 0.25}
                fill="none"
                stroke="#38bdf8"
                strokeWidth={strokeWidth}
              />
            ) : null}
            <rect
              x={pillX}
              y={pillY}
              width={pillW}
              height={pillH}
              rx={fontSize * 0.2}
              fill={palette.pillFillHex}
              stroke={palette.pillBorderHex}
              strokeWidth={Math.max(0.75, strokeWidth * 0.4)}
            />
            <text
              x={pillX + pillW / 2}
              y={pillY + pillH / 2}
              textAnchor="middle"
              dominantBaseline="central"
              fill={palette.pillTextHex}
              fontSize={fontSize}
              fontFamily="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
              fontWeight="600"
            >
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

type AnnotatedPhotoThumbnailProps = {
  large?: boolean;
  src: string | null;
  alt: string;
  width: number;
  height: number;
  marks?: readonly PhotoMark[];
};

/** Renders a square thumbnail frame with pixel-exact SVG mark alignment
 *  for portrait, landscape, and square photos. */
export function AnnotatedPhotoThumbnail({
  large,
  src,
  alt,
  width,
  height,
  marks,
}: AnnotatedPhotoThumbnailProps) {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const fitClass = safeW >= safeH ? 'w-full' : 'h-full';

  return (
    <div className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-foreground/5 ${large ? 'aspect-square w-full' : 'h-20 w-20'}`}>
      {src ? (
        <div
          className={`relative ${fitClass} max-h-full max-w-full`}
          style={{ aspectRatio: `${safeW} / ${safeH}` }}
        >
          <img draggable={false} src={src} alt={alt} className="block h-full w-full" />
          {marks && marks.length > 0 ? (
            <MarkSvgLayer width={safeW} height={safeH} marks={marks} />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
