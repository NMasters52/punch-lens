import { useId, useRef, type ReactNode } from 'react';

export function Actions({ photo, children }: { photo?: number; children: ReactNode }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div>
      <button
        type="button"
        ref={trigger}
        popoverTarget={id}
        aria-label={photo ? `More actions for Photo ${photo}` : 'Walk menu'}
        className="min-h-11 min-w-11 rounded-md px-2 text-sm font-medium hover:bg-background"
      >
        {photo ? (
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="currentColor" className="mx-auto">
            <circle cx="4" cy="10" r="1.75" />
            <circle cx="10" cy="10" r="1.75" />
            <circle cx="16" cy="10" r="1.75" />
          </svg>
        ) : 'Menu ▾'}
      </button>
      <div
        id={id}
        popover="auto"
        className="actions"
        onBeforeToggle={(event) => {
          if (event.newState !== 'open') return;
          const rect = trigger.current!.getBoundingClientRect();
          const panel = event.currentTarget;
          const above = rect.bottom > window.innerHeight / 2;
          panel.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;
          panel.style.top = above ? 'auto' : `${rect.bottom}px`;
          panel.style.bottom = above ? `${window.innerHeight - rect.top}px` : 'auto';
          panel.style.maxHeight = `${(above ? rect.top : window.innerHeight - rect.bottom) - 8}px`;
        }}
        onClick={(event) => {
          if ((event.target as Element).closest('button:enabled')) event.currentTarget.hidePopover?.();
        }}
      >
        {children}
      </div>
    </div>
  );
}
