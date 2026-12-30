import { Actions } from './Actions';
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
  onToggleMove?: () => void;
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
  onToggleMove,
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

  const markCount = photo.marks?.length ?? 0;
  const preview = (
    <AnnotatedPhotoThumbnail
      large
      src={thumbUrl}
      alt={`Photo ${displayNumber}`}
      width={photo.width}
      height={photo.height}
      marks={photo.marks}
    />
  );

  return (
    <li
      ref={containerRef}
      style={containerStyle}
      data-photo-id={photo.id}
      className={`rounded-lg border border-border bg-card p-3 ${isDragging ? 'opacity-40' : ''}`}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(7.5rem,40%)] items-center gap-3">
        {dragHandleProps ? (
          <button
            type="button"
            {...dragHandleProps}
            aria-label={`Drag to reorder Photo ${displayNumber}`}
            className="relative cursor-grab touch-none select-none rounded-lg ring-2 ring-foreground active:cursor-grabbing"
          >
            {preview}
            <span className="absolute inset-x-0 bottom-0 rounded-b-lg bg-primary py-2 text-sm font-medium text-primary-foreground">
              ↕ Drag photo
            </span>
          </button>
        ) : preview}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">Photo {displayNumber}</p>
            <Actions photo={displayNumber}>
              <button
                type="button"
                disabled={disabled || removing}
                onClick={() => onRemove(photo.id)}
                className="text-danger-foreground"
              >
                {removing ? 'Removing…' : 'Remove photo'}
              </button>
            </Actions>
          </div>
          {dragHandleProps ? (
            canMoveToTop && (
              <button type="button" className="photo-action" onClick={() => onMoveToTop?.(photo.id)}>
                Move to top
              </button>
            )
          ) : (
            <>
              {(!noteOpen || !note.length) && (
                <button
                  ref={noteOpen ? undefined : addNoteButtonRef}
                  type="button"
                  disabled={disabled}
                  onClick={noteOpen ? handleHideNote : handleOpenNote}
                  className="photo-action"
                >
                  <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                    <path d="M4 4h16v12l-5 5H4zM15 21v-5h5M8 9h8M8 13h5" />
                  </svg>
                  {noteOpen ? 'Hide note' : 'Add note'}
                </button>
              )}
              {onMark && (
                <button type="button" disabled={disabled || removing} onClick={() => onMark(photo.id)} className="photo-action">
                  <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
                    <path d="m4 16 13-13 4 4-13 13-5 1zM14 6l4 4" />
                  </svg>
                  Edit photo{markCount ? ` (${markCount})` : ''}
                </button>
              )}
            </>
          )}
          {onToggleMove && (
            <button
              type="button"
              onClick={onToggleMove}
              disabled={dragDisabled}
              aria-pressed={Boolean(dragHandleProps)}
              className="photo-action"
            >
              <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d={dragHandleProps ? 'M5 12l4 4L19 6' : 'M12 3v18M7 8l5-5 5 5M7 16l5 5 5-5'} />
              </svg>
              {dragHandleProps ? 'Done' : 'Move'}
            </button>
          )}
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
