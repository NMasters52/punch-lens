import { useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { MAX_NOTE_CHARS, type WalkPhoto } from '../types/walk';
import { AnnotatedPhotoThumbnail } from './AnnotatedPhoto';

export type DragHandleProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  ref?: (node: HTMLButtonElement | null) => void;
};

export type PhotoCardProps = {
  photo: WalkPhoto;
  displayNumber: number;
  onNoteChange: (photoId: string, note: string) => void;
  onNoteBlur?: (photoId: string) => void;
  onRemove: (photoId: string) => void;
  onMark?: (photoId: string) => void;
  onMoveToTop?: (photoId: string) => void;
  canMoveToTop?: boolean;
  dragHandleProps?: DragHandleProps;
  dragDisabled?: boolean;
  isDragging?: boolean;
  containerRef?: (node: HTMLLIElement | null) => void;
  containerStyle?: CSSProperties;
  disabled?: boolean;
  removing?: boolean;
};

export function PhotoCard({
  photo,
  displayNumber,
  onNoteChange,
  onNoteBlur,
  onRemove,
  onMark,
  onMoveToTop,
  canMoveToTop,
  dragHandleProps,
  dragDisabled,
  isDragging,
  containerRef,
  containerStyle,
  disabled,
  removing,
}: PhotoCardProps) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [note, setNote] = useState(photo.note);
  const [noteOpen, setNoteOpen] = useState(() => photo.note.length > 0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const addNoteButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const url = URL.createObjectURL(photo.blob);
    setThumbUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo.blob, photo.id]);

  useEffect(() => {
    setNote(photo.note);
    if (photo.note.length > 0) {
      setNoteOpen(true);
    }
  }, [photo.note]);

  const handleOpenNote = () => {
    if (disabled) return;
    flushSync(() => setNoteOpen(true));
    textareaRef.current?.focus();
  };

  const handleHideNote = () => {
    if (note.length > 0) return;
    onNoteBlur?.(photo.id);
    flushSync(() => setNoteOpen(false));
    addNoteButtonRef.current?.focus();
  };

  const { ref: handleRef, className: handleClassName, ...handleRest } = dragHandleProps ?? {};
  const markCount = photo.marks?.length ?? 0;

  return (
    <li
      ref={containerRef}
      style={containerStyle}
      data-photo-id={photo.id}
      className={`rounded-lg border border-border bg-card p-3 ${isDragging ? 'opacity-40' : ''}`}
    >
      <div className="flex items-start gap-2.5">
        {dragHandleProps ? (
          <button
            ref={handleRef}
            type="button"
            disabled={dragDisabled}
            aria-label={`Drag to reorder Photo ${displayNumber}`}
            title="Drag to reorder"
            className={`mt-1 inline-flex min-h-11 min-w-9 shrink-0 touch-none items-center justify-center rounded border border-border text-muted hover:border-foreground hover:text-foreground focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-foreground disabled:cursor-not-allowed disabled:opacity-40 ${
              dragDisabled ? '' : 'cursor-grab active:cursor-grabbing'
            } ${handleClassName ?? ''}`}
            {...handleRest}
          >
            <svg width="14" height="18" viewBox="0 0 14 18" aria-hidden="true" fill="currentColor">
              <circle cx="4" cy="3" r="1.5" />
              <circle cx="10" cy="3" r="1.5" />
              <circle cx="4" cy="9" r="1.5" />
              <circle cx="10" cy="9" r="1.5" />
              <circle cx="4" cy="15" r="1.5" />
              <circle cx="10" cy="15" r="1.5" />
            </svg>
          </button>
        ) : null}
        <AnnotatedPhotoThumbnail
          src={thumbUrl}
          alt={`Photo ${displayNumber}`}
          width={photo.width}
          height={photo.height}
          marks={photo.marks}
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Photo {displayNumber}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {!noteOpen ? (
              <button
                ref={addNoteButtonRef}
                type="button"
                disabled={disabled}
                onClick={handleOpenNote}
                className="min-h-11 border border-foreground px-3 py-1 text-sm focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-foreground disabled:opacity-50"
              >
                Add note
              </button>
            ) : note.length === 0 ? (
              <button
                type="button"
                disabled={disabled}
                onClick={handleHideNote}
                className="min-h-11 border border-foreground px-3 py-1 text-sm focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-foreground disabled:opacity-50"
              >
                Hide note
              </button>
            ) : null}
            {onMark ? (
              <button
                type="button"
                disabled={disabled || removing}
                onClick={() => onMark(photo.id)}
                className="min-h-11 border border-foreground px-3 py-1 text-sm focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-foreground disabled:opacity-50"
              >
                {markCount > 0 ? `Mark (${markCount})` : 'Mark'}
              </button>
            ) : null}
            {onMoveToTop && displayNumber > 1 ? (
              <button
                type="button"
                disabled={!canMoveToTop}
                onClick={() => onMoveToTop(photo.id)}
                className="min-h-11 border border-foreground px-3 py-1 text-sm focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-foreground disabled:opacity-50"
              >
                Move to top
              </button>
            ) : null}
            <button
              type="button"
              disabled={disabled || removing}
              onClick={() => onRemove(photo.id)}
              className="min-h-11 border border-foreground px-3 py-1 text-sm focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-foreground disabled:opacity-50"
            >
              {removing ? 'Removing…' : 'Remove photo'}
            </button>
          </div>
        </div>
      </div>
      {noteOpen ? (
        <div className="mt-3">
          <label className="block text-xs" htmlFor={`note-${photo.id}`}>
            Note (optional)
          </label>
          <textarea
            ref={textareaRef}
            id={`note-${photo.id}`}
            value={note}
            maxLength={MAX_NOTE_CHARS}
            disabled={disabled}
            rows={3}
            onChange={(e) => {
              const next = e.target.value.slice(0, MAX_NOTE_CHARS);
              setNote(next);
              onNoteChange(photo.id, next);
            }}
            onBlur={() => onNoteBlur?.(photo.id)}
            className="mt-1 w-full border border-foreground px-2 py-1 text-base focus:outline focus:outline-2 focus:outline-offset-1 focus:outline-foreground disabled:opacity-50"
          />
          <p className="mt-1 text-right text-xs text-muted" aria-live="polite">
            {note.length} / {MAX_NOTE_CHARS}
          </p>
        </div>
      ) : null}
    </li>
  );
}
