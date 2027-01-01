import { useState } from 'react';
import {
  SAMPLE_CHECKLIST_ITEMS,
  type SampleChecklistState,
} from '../lib/sampleWalk';

type SampleWalkBarProps = {
  canReset: boolean;
  hasRealWork: boolean;
  busy?: boolean;
  onReset: () => void;
  onExit: () => void;
};

/** Sticky bar pinned beneath the app header while exploring the sample walk so
 *  leaving sample mode or resetting it is always one tap away from any scroll depth. */
export function SampleWalkBar({
  canReset,
  hasRealWork,
  busy = false,
  onReset,
  onExit,
}: SampleWalkBarProps) {
  return (
    <div
      role="region"
      aria-label="Sample walk bar"
      className="flex items-center justify-between gap-2 border-t border-border bg-background/80 px-4 py-1.5 sm:px-6"
    >
      <button
        type="button"
        disabled={busy}
        onClick={onExit}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-primary bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:opacity-50"
      >
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12.5 4.5 7 10l5.5 5.5" />
        </svg>
        {hasRealWork ? 'Back to my walk' : 'Exit sample'}
      </button>
      <button
        type="button"
        disabled={busy || !canReset}
        onClick={onReset}
        className="min-h-11 rounded-md border border-foreground/40 bg-surface px-3 py-2 text-sm font-medium text-foreground hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:opacity-45"
      >
        Reset sample
      </button>
    </div>
  );
}

type SampleWalkBannerProps = {
  checklist: SampleChecklistState;
  hasRealWork: boolean;
  busy?: boolean;
  onExit: () => void;
};

export function SampleWalkBanner({
  checklist,
  hasRealWork,
  busy = false,
  onExit,
}: SampleWalkBannerProps) {
  const [checklistOpen, setChecklistOpen] = useState(true);
  const completedCount = SAMPLE_CHECKLIST_ITEMS.filter((item) => checklist[item.key]).length;
  const totalCount = SAMPLE_CHECKLIST_ITEMS.length;
  const allDone = completedCount === totalCount;

  return (
    <section
      aria-label="Sample walk mode"
      className="mb-4 rounded-lg border-2 border-dashed border-foreground/45 bg-card p-3.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center rounded-full bg-primary px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-primary-foreground">
          Sample walk
        </span>
        <span className="text-xs text-muted">Separate from your reports</span>
      </div>

      <div className="mt-2.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-foreground">Try these features</p>
          <div className="flex items-center gap-2">
            <p
              aria-live="polite"
              className={`text-xs font-medium tabular-nums ${
                allDone ? 'text-success-foreground' : 'text-muted'
              }`}
            >
              {allDone ? '✓ ' : ''}
              {completedCount} of {totalCount} done
            </p>
            <button
              type="button"
              onClick={() => setChecklistOpen((open) => !open)}
              aria-expanded={checklistOpen}
              className="text-xs font-medium text-muted underline hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
              {checklistOpen ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>

        {checklistOpen ? (
          <ul
            aria-label="Sample walk checklist"
            className="mt-2 grid grid-cols-2 gap-1.5"
          >
            {SAMPLE_CHECKLIST_ITEMS.map((item) => {
              const done = checklist[item.key];
              return (
                <li
                  key={item.key}
                  data-task={item.key}
                  data-done={done ? 'true' : 'false'}
                  className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                    done
                      ? 'border-success bg-success-surface font-medium text-success-foreground'
                      : 'border-border bg-surface text-foreground'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      done
                        ? 'border-success bg-success text-white'
                        : 'border-foreground/35 bg-card'
                    }`}
                  >
                    {done ? (
                      <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M2.2 6.2 4.8 8.8 9.8 3.4" />
                      </svg>
                    ) : null}
                  </span>
                  <span className="min-w-0 truncate">{item.label}</span>
                  <span className="sr-only">{done ? '(done)' : '(not done yet)'}</span>
                </li>
              );
            })}
          </ul>
        ) : null}

        {allDone ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <p className="text-xs font-medium text-success-foreground">
              You have tried every feature. Ready for your own walk?
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={onExit}
              className="min-h-11 rounded-md border border-primary bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:opacity-50"
            >
              {hasRealWork ? 'Back to my walk' : 'Start my own walk'}
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
