import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { flushSync } from 'react-dom';
import {
  MAX_MARK_TEXT_CHARS,
  type MarkColor,
  type PhotoMark,
  type WalkPhoto,
} from '../types/walk';
import {
  MARK_COLORS,
  MARK_COLOR_PALETTE,
  clamp01,
  cloneMarks,
  hitTestMarks,
  translateMark,
} from '../lib/marks';
import { MarkSvgLayer } from './AnnotatedPhoto';

type MarkupTool = 'arrow' | 'circle' | 'line' | 'text' | 'select';

type PhotoMarkupDialogProps = {
  photo: WalkPhoto;
  displayNumber: number;
  onSave: (photoId: string, marks: PhotoMark[]) => void;
  onClose: () => void;
};

type DragGesture =
  | {
      mode: 'draw';
      pointerId: number;
      tool: 'arrow' | 'circle' | 'line';
      startX: number;
      startY: number;
      color: MarkColor;
      markId: string;
    }
  | {
      mode: 'move';
      pointerId: number;
      markId: string;
      originMark: PhotoMark;
      startX: number;
      startY: number;
      moved: boolean;
    };

function makeMarkId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `mark-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function buildShapeMark(
  tool: 'arrow' | 'circle' | 'line',
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: MarkColor,
): PhotoMark {
  if (tool === 'circle') {
    return {
      id,
      kind: 'circle',
      cx: (x1 + x2) / 2,
      cy: (y1 + y2) / 2,
      rx: Math.abs(x2 - x1) / 2,
      ry: Math.abs(y2 - y1) / 2,
      color,
    };
  }
  return { id, kind: tool, x1, y1, x2, y2, color };
}

export function PhotoMarkupDialog({
  photo,
  displayNumber,
  onSave,
  onClose,
}: PhotoMarkupDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const gestureRef = useRef<DragGesture | null>(null);

  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 400,
    height: 400,
  });
  const [tool, setTool] = useState<MarkupTool>('arrow');
  const [color, setColor] = useState<MarkColor>('red');
  const [marks, setMarks] = useState<PhotoMark[]>(() => cloneMarks(photo.marks) ?? []);
  const [history, setHistory] = useState<PhotoMark[][]>([]);
  const [draftMark, setDraftMark] = useState<PhotoMark | null>(null);
  const [selectedMarkId, setSelectedMarkId] = useState<string | null>(null);
  const [pendingText, setPendingText] = useState<{ x: number; y: number; value: string } | null>(
    null,
  );

  useEffect(() => {
    const url = URL.createObjectURL(photo.blob);
    setImgUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo.blob, photo.id]);

  useEffect(() => {
    const element = dialogRef.current!;
    const previousFocus = document.activeElement;
    if (typeof element.showModal === 'function') element.showModal();
    else element.setAttribute('open', '');
    return () => {
      if (typeof element.close === 'function') element.close();
      else element.removeAttribute('open');
      if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const rect = stage.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };
    measure();
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(measure);
      observer.observe(stage);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const safeW = Math.max(1, photo.width);
  const safeH = Math.max(1, photo.height);
  const scale = Math.min(stageSize.width / safeW, stageSize.height / safeH);
  const boxW = Math.max(1, Math.floor(safeW * scale));
  const boxH = Math.max(1, Math.floor(safeH * scale));

  const pushMarks = (next: PhotoMark[]) => {
    setHistory((prev) => [...prev, marks]);
    setMarks(next);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const previous = history[history.length - 1]!;
    setHistory((prev) => prev.slice(0, -1));
    setMarks(previous);
    setSelectedMarkId((cur) => (cur && previous.some((m) => m.id === cur) ? cur : null));
  };

  const handleClearAll = () => {
    if (marks.length === 0) return;
    pushMarks([]);
    setSelectedMarkId(null);
    setPendingText(null);
  };

  const handleDeleteSelected = () => {
    if (!selectedMarkId) return;
    pushMarks(marks.filter((m) => m.id !== selectedMarkId));
    setSelectedMarkId(null);
  };

  const commitPendingText = () => {
    if (!pendingText) return;
    const trimmed = pendingText.value.trim().slice(0, MAX_MARK_TEXT_CHARS);
    if (!trimmed) {
      setPendingText(null);
      return;
    }
    const newMark: PhotoMark = {
      id: makeMarkId(),
      kind: 'text',
      x: pendingText.x,
      y: pendingText.y,
      text: trimmed,
      color,
    };
    pushMarks([...marks, newMark]);
    setPendingText(null);
  };

  const pointerToNormalized = (e: ReactPointerEvent<HTMLDivElement>): { nx: number; ny: number } | null => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return {
      nx: clamp01((e.clientX - rect.left) / rect.width),
      ny: clamp01((e.clientY - rect.top) / rect.height),
    };
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary) return;
    const pos = pointerToNormalized(e);
    if (!pos) return;

    if (tool === 'text') {
      e.preventDefault();
      flushSync(() => {
        setPendingText((cur) => ({ x: pos.nx, y: pos.ny, value: cur?.value ?? '' }));
      });
      textInputRef.current?.focus();
      return;
    }

    if (tool === 'select') {
      const hitId = hitTestMarks(marks, pos.nx, pos.ny);
      setSelectedMarkId(hitId);
      if (!hitId) return;
      const originMark = marks.find((m) => m.id === hitId);
      if (!originMark) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      gestureRef.current = {
        mode: 'move',
        pointerId: e.pointerId,
        markId: hitId,
        originMark,
        startX: pos.nx,
        startY: pos.ny,
        moved: false,
      };
      return;
    }

    e.preventDefault();
    setPendingText(null);
    setSelectedMarkId(null);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const markId = makeMarkId();
    gestureRef.current = {
      mode: 'draw',
      pointerId: e.pointerId,
      tool,
      startX: pos.nx,
      startY: pos.ny,
      color,
      markId,
    };
    setDraftMark(buildShapeMark(tool, markId, pos.nx, pos.ny, pos.nx, pos.ny, color));
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    const pos = pointerToNormalized(e);
    if (!pos) return;

    if (gesture.mode === 'draw') {
      setDraftMark(
        buildShapeMark(
          gesture.tool,
          gesture.markId,
          gesture.startX,
          gesture.startY,
          pos.nx,
          pos.ny,
          gesture.color,
        ),
      );
      return;
    }

    const dx = pos.nx - gesture.startX;
    const dy = pos.ny - gesture.startY;
    if (Math.hypot(dx, dy) > 0.005) {
      gesture.moved = true;
    }
    const movedMark = translateMark(gesture.originMark, dx, dy);
    setDraftMark(movedMark);
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    gestureRef.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    const pos = pointerToNormalized(e);

    if (gesture.mode === 'draw') {
      const endX = pos ? pos.nx : gesture.startX;
      const endY = pos ? pos.ny : gesture.startY;
      setDraftMark(null);
      const dist = Math.hypot(endX - gesture.startX, endY - gesture.startY);
      if (dist < 0.015) return;
      const committed = buildShapeMark(
        gesture.tool,
        gesture.markId,
        gesture.startX,
        gesture.startY,
        endX,
        endY,
        gesture.color,
      );
      pushMarks([...marks, committed]);
      return;
    }

    const updated = draftMark;
    setDraftMark(null);
    if (gesture.moved && updated) {
      pushMarks(marks.map((m) => (m.id === gesture.markId ? updated : m)));
    }
  };

  const handlePointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;
    gestureRef.current = null;
    setDraftMark(null);
  };

  const previewMarks: PhotoMark[] = (() => {
    let list = marks;
    if (draftMark) {
      if (gestureRef.current?.mode === 'move') {
        list = list.map((m) => (m.id === draftMark.id ? draftMark : m));
      } else {
        list = [...list, draftMark];
      }
    }
    if (pendingText && pendingText.value.trim()) {
      list = [
        ...list,
        {
          id: '__pending_text__',
          kind: 'text',
          x: pendingText.x,
          y: pendingText.y,
          text: pendingText.value.trim(),
          color,
        },
      ];
    }
    return list;
  })();

  const handleDone = () => {
    let finalMarks = marks;
    if (pendingText && pendingText.value.trim()) {
      finalMarks = [
        ...marks,
        {
          id: makeMarkId(),
          kind: 'text',
          x: pendingText.x,
          y: pendingText.y,
          text: pendingText.value.trim().slice(0, MAX_MARK_TEXT_CHARS),
          color,
        },
      ];
    }
    onSave(photo.id, finalMarks);
  };

  const tools: Array<{ id: MarkupTool; label: string }> = [
    { id: 'arrow', label: 'Arrow' },
    { id: 'circle', label: 'Circle' },
    { id: 'line', label: 'Line' },
    { id: 'text', label: 'Text' },
    { id: 'select', label: 'Move / Delete' },
  ];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="photo-markup-title"
      aria-modal="true"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-surface p-0 text-foreground backdrop:bg-black/70"
    >
      <div className="flex h-full flex-col overflow-hidden">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-surface px-3 py-2 pt-[max(.5rem,env(safe-area-inset-top))]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 border border-foreground px-3 text-sm"
          >
            Cancel
          </button>
          <h2 id="photo-markup-title" className="truncate text-sm font-semibold">
            Edit photo {displayNumber}
            {marks.length > 0 ? ` (${marks.length})` : ''}
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={history.length === 0}
              onClick={handleUndo}
              className="min-h-11 border border-foreground px-3 text-sm disabled:opacity-40"
            >
              Undo
            </button>
            <button
              type="button"
              disabled={marks.length === 0}
              onClick={handleClearAll}
              className="min-h-11 border border-foreground px-3 text-sm disabled:opacity-40"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={handleDone}
              className="min-h-11 border border-primary bg-primary px-4 text-sm font-semibold text-primary-foreground"
            >
              Done
            </button>
          </div>
        </div>

        <div
          ref={stageRef}
          className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-background p-3"
        >
          <div
            ref={canvasRef}
            data-testid="markup-canvas"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            style={{ width: `${boxW}px`, height: `${boxH}px` }}
            className={`relative touch-none select-none border border-border bg-card ${
              tool === 'select' ? 'cursor-move' : 'cursor-crosshair'
            }`}
          >
            {imgUrl ? (
              <img
                src={imgUrl}
                alt={`Photo ${displayNumber} markup preview`}
                draggable={false}
                className="pointer-events-none block h-full w-full select-none"
              />
            ) : null}
            <MarkSvgLayer
              width={safeW}
              height={safeH}
              marks={previewMarks}
              selectedMarkId={tool === 'select' ? selectedMarkId : null}
            />
          </div>
        </div>

        <div className="shrink-0 border-t border-border bg-surface px-3 pt-2 pb-[max(.75rem,env(safe-area-inset-bottom))]">
          {pendingText ? (
            <form
              className="mb-2 flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                commitPendingText();
              }}
            >
              <label htmlFor="markup-text-input" className="sr-only">
                Label text
              </label>
              <input
                ref={textInputRef}
                id="markup-text-input"
                type="text"
                value={pendingText.value}
                maxLength={MAX_MARK_TEXT_CHARS}
                placeholder="Type label for photo…"
                onChange={(e) =>
                  setPendingText((cur) =>
                    cur ? { ...cur, value: e.target.value.slice(0, MAX_MARK_TEXT_CHARS) } : null,
                  )
                }
                className="min-h-11 min-w-0 flex-1 border border-foreground bg-card px-3 text-base"
              />
              <button
                type="submit"
                disabled={!pendingText.value.trim()}
                className="min-h-11 border border-primary bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-40"
              >
                Place
              </button>
              <button
                type="button"
                onClick={() => setPendingText(null)}
                className="min-h-11 border border-foreground px-3 text-sm"
              >
                Cancel
              </button>
            </form>
          ) : null}

          {tool === 'select' && selectedMarkId ? (
            <div className="mb-2 flex items-center justify-between gap-2 text-xs text-muted">
              <span>Drag the selected mark to move it.</span>
              <button
                type="button"
                onClick={handleDeleteSelected}
                className="min-h-11 border border-danger px-3 text-sm font-medium text-danger-foreground"
              >
                Delete mark
              </button>
            </div>
          ) : tool === 'text' && !pendingText ? (
            <p className="mb-2 text-xs text-muted">Tap anywhere on the photo to place text.</p>
          ) : tool === 'select' ? (
            <p className="mb-2 text-xs text-muted">Tap an existing mark to move or delete it.</p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Markup tools">
              {tools.map((item) => {
                const active = tool === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setTool(item.id);
                      if (item.id !== 'select') setSelectedMarkId(null);
                      if (item.id !== 'text') setPendingText(null);
                    }}
                    className={`min-h-11 border px-3 text-sm font-medium ${
                      active
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-foreground bg-surface text-foreground'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2" role="group" aria-label="Markup colors">
              {MARK_COLORS.map((swatch) => {
                const palette = MARK_COLOR_PALETTE[swatch];
                const active = color === swatch;
                return (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={`${palette.label} color`}
                    aria-pressed={active}
                    onClick={() => setColor(swatch)}
                    className={`flex h-11 w-11 items-center justify-center rounded-full border-2 ${
                      active ? 'border-foreground ring-2 ring-foreground ring-offset-1' : 'border-border'
                    }`}
                  >
                    <span
                      className="block h-6 w-6 rounded-full border border-border"
                      style={{ backgroundColor: palette.strokeHex }}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
