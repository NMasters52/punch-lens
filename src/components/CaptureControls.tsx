import { useEffect, useId, useState, type ReactNode, type RefObject } from 'react';

type CaptureControlsProps = {
  cameraInputRef: RefObject<HTMLInputElement | null>;
  libraryInputRef: RefObject<HTMLInputElement | null>;
  scrollContainerRef?: RefObject<HTMLElement | null>;
  onCameraChange: (files: FileList | null) => void;
  onLibraryChange: (files: FileList | null) => void;
  disabled: boolean;
  disabledReason?: string;
  notice?: ReactNode;
};

export function CaptureControls({
  cameraInputRef,
  libraryInputRef,
  scrollContainerRef,
  onCameraChange,
  onLibraryChange,
  disabled,
  disabledReason,
  notice,
}: CaptureControlsProps) {
  const cameraId = useId();
  const libraryId = useId();

  const [jump, setJump] = useState<'top' | 'bottom' | null>(null);
  useEffect(() => {
    const el = scrollContainerRef?.current;
    if (!el) return;
    const update = () => {
      const distance = el.scrollHeight - el.clientHeight;
      setJump(distance <= 1 ? null : el.scrollTop > distance / 2 ? 'top' : 'bottom');
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    observer?.observe(el);
    if (el.firstElementChild) observer?.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [scrollContainerRef]);

  return (
    <div className="capture-bar shrink-0 border-t border-border bg-surface px-4 pt-2 sm:px-6 pb-[max(.5rem,env(safe-area-inset-bottom))]">
      {notice ? <div className="mb-2">{notice}</div> : null}
      <div className="flex gap-2">
        <label
          htmlFor={cameraId}
          className={`inline-flex flex-1 cursor-pointer items-center justify-center border border-foreground px-1 py-3 text-sm font-medium focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foreground ${
            disabled ? 'cursor-not-allowed opacity-50' : ''
          }`}
        >
          Take photo
          <input
            ref={cameraInputRef}
            id={cameraId}
            type="file"
            accept="image/*"
            capture="environment"
            disabled={disabled}
            className="sr-only"
            onChange={(e) => {
              onCameraChange(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
        <label
          htmlFor={libraryId}
          className={`inline-flex flex-1 cursor-pointer items-center justify-center border border-foreground px-1 py-3 text-sm font-medium focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foreground ${
            disabled ? 'cursor-not-allowed opacity-50' : ''
          }`}
        >
          Add photos
          <input
            ref={libraryInputRef}
            id={libraryId}
            type="file"
            accept="image/jpeg,image/png,image/heic"
            multiple
            disabled={disabled}
            className="sr-only"
            onChange={(e) => {
              onLibraryChange(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
        {jump && (
          <button
            type="button"
            aria-label={jump === 'top' ? 'Back to top' : 'Jump to bottom'}
            className="min-w-11 rounded-lg text-xl"
            onClick={() => {
              const el = scrollContainerRef?.current;
              if (el) el.scrollTop = jump === 'top' ? 0 : el.scrollHeight;
            }}
          >
            {jump === 'top' ? '↑' : '↓'}
          </button>
        )}
      </div>
      {disabled && disabledReason ? (
        <p className="mt-2 text-sm text-muted">{disabledReason}</p>
      ) : null}
    </div>
  );
}