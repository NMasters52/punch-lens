import { useId } from 'react';

type GettingStartedCardProps = {
  inSampleMode?: boolean;
  sampleDisabled?: boolean;
  onExploreSample: () => void;
  onDismiss: () => void;
};

const STEPS = [
  {
    title: 'Add photos.',
    body: 'Use Take photo or Add photos below to collect up to 50 photos for a walk.',
  },
  {
    title: 'Mark up and add notes.',
    body: 'Tap Edit photo to place arrows, circles, lines, or labels, add optional notes, and reorder photos.',
  },
  {
    title: 'Export a PDF.',
    body: 'Tap Export PDF to build a 2×2 sheet with your job ID, markup, and notes ready to share or download.',
  },
] as const;

export function GettingStartedCard({
  inSampleMode = false,
  sampleDisabled = false,
  onExploreSample,
  onDismiss,
}: GettingStartedCardProps) {
  const headingId = useId();

  return (
    <section
      aria-labelledby={headingId}
      className="mb-4 rounded-lg border border-foreground/25 bg-card p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id={headingId} className="text-base font-semibold text-pretty">
            Let&apos;s get started
          </h2>
          <p className="mt-1 text-sm text-muted">
            Turn job-site photos and notes into a clean PDF report. Everything stays on this device.
          </p>
        </div>
      </div>

      <ol className="mt-3 space-y-2.5 text-sm">
        {STEPS.map((step, index) => (
          <li key={step.title} className="flex items-start gap-2.5">
            <span
              aria-hidden="true"
              className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-foreground/40 text-xs font-semibold tabular-nums"
            >
              {index + 1}
            </span>
            <p className="min-w-0 leading-snug">
              <strong className="font-semibold text-foreground">{step.title}</strong>{' '}
              <span className="text-muted">{step.body}</span>
            </p>
          </li>
        ))}
      </ol>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {!inSampleMode ? (
          <button
            type="button"
            disabled={sampleDisabled}
            onClick={onExploreSample}
            className="min-h-11 rounded-md border border-primary bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:opacity-50"
          >
            Explore sample walk
          </button>
        ) : null}
        <button
          type="button"
          onClick={onDismiss}
          className="min-h-11 rounded-md border border-foreground bg-surface px-3.5 py-2 text-sm font-medium text-foreground hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          {inSampleMode ? 'Close guide' : 'Dismiss'}
        </button>
      </div>
    </section>
  );
}
