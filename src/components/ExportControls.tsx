const actionButtonClass =
  'min-h-11 rounded-md border px-3 py-2 text-sm font-medium focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-foreground disabled:opacity-50';
const primaryButtonClass = `${actionButtonClass} border-primary bg-primary text-primary-foreground`;
const outlineButtonClass = `${actionButtonClass} border-foreground bg-card text-foreground`;
const mutedButtonClass = `${actionButtonClass} border-border bg-card text-foreground`;

type ExportControlsProps = {
  variant?: 'default' | 'sample';
  exporting: boolean;
  exportProgress?: { photosDone: number; totalPhotos: number } | null;
  exportError?: string | null;
  exportReady?: { filename: string } | null;
  exportReadyNote?: string;
  exportWarnings?: string[];
  exportShared?: boolean;
  exportDownloaded?: boolean;
  savedToRecent?: boolean;
  canQuickClear?: boolean;
  clearing?: boolean;
  onShare: () => void;
  onDownload: () => void;
  onDismissExport: () => void;
  onRetryExport: () => void;
  onQuickClear?: () => void;
};

export function ExportControls({
  variant = 'default',
  exporting,
  exportProgress,
  exportError,
  exportReady,
  exportReadyNote,
  exportWarnings,
  exportShared,
  exportDownloaded,
  savedToRecent,
  canQuickClear,
  clearing,
  onShare,
  onDownload,
  onDismissExport,
  onRetryExport,
  onQuickClear,
}: ExportControlsProps) {
  const isSample = variant === 'sample';
  const showGreenCard = isSample || savedToRecent !== false;
  const promoteClearButton = Boolean(exportShared && savedToRecent);
  const clearLabel = clearing ? 'Clearing…' : 'Clear & start new';

  if (isSample) {
    return (
      <div>
        {exporting && exportProgress ? (
          <div
            role="status"
            aria-live="polite"
            className="mb-4 rounded-lg border border-foreground/35 bg-card p-4 text-sm font-medium text-foreground"
          >
            Preparing sample PDF: {exportProgress.photosDone} of {exportProgress.totalPhotos} photos
          </div>
        ) : null}
        {exportError ? (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-danger bg-danger-surface p-4 text-sm text-danger-foreground"
          >
            <p className="font-medium">{exportError}</p>
            <button
              type="button"
              onClick={onRetryExport}
              className="mt-3 min-h-11 rounded-md border border-danger bg-card px-3.5 py-2 text-sm font-medium text-danger-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
              Retry export
            </button>
          </div>
        ) : null}
        {exportReady ? (
          <div className="mb-4 rounded-lg border-2 border-success bg-success-surface p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5" role="status">
                <span
                  aria-hidden="true"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-success text-white"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 12 12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M2.2 6.2 4.8 8.8 9.8 3.4" />
                  </svg>
                </span>
                <p className="text-sm font-bold uppercase tracking-wide text-success-foreground">
                  Sample PDF ready
                </p>
              </div>
              <button
                type="button"
                onClick={onDismissExport}
                className="min-h-11 shrink-0 px-2 text-sm font-medium text-success-foreground underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
              >
                Dismiss
              </button>
            </div>
            <div className="mt-2.5 space-y-1">
              <p className="wrap-anywhere text-base font-semibold text-foreground">
                {exportReady.filename}
              </p>
              {exportReadyNote ? (
                <p className="text-xs text-success-foreground/90">{exportReadyNote}</p>
              ) : null}
            </div>
            {exportWarnings?.map((warning) => (
              <p key={warning} className="mt-3 text-xs text-foreground" role="note">
                {warning}
              </p>
            ))}
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={onShare}
                className={exportShared ? mutedButtonClass : primaryButtonClass}
              >
                {exportShared ? '✓ Shared' : 'Save / Share'}
              </button>
              <button
                type="button"
                onClick={onDownload}
                className={`${actionButtonClass} border-foreground bg-surface text-foreground hover:bg-background`}
              >
                {exportDownloaded ? 'Download started' : 'Download'}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div>
      {exporting && exportProgress ? (
        <p className="mt-2 text-sm" role="status" aria-live="polite">
          Preparing PDF: {exportProgress.photosDone} of {exportProgress.totalPhotos} photos
        </p>
      ) : null}
      {exportError ? (
        <div className="mt-2 text-sm" role="alert">
          <p>{exportError}</p>
          <button
            type="button"
            onClick={onRetryExport}
            className="mt-2 border border-foreground px-3 py-1 text-sm focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-foreground"
          >
            Retry export
          </button>
        </div>
      ) : null}
      {exportReady ? (
        <div
          className={`mb-4 rounded-lg border p-3 ${
            showGreenCard
              ? `bg-success-surface ${exportShared ? 'border-2 border-success' : 'border-success'}`
              : 'border-border bg-card'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0" role="status">
              <p
                className={`flex items-center gap-1 text-xs font-semibold uppercase tracking-wide ${
                  showGreenCard ? 'text-success-foreground' : 'text-foreground'
                }`}
              >
                <span aria-hidden="true">✓</span> PDF ready
              </p>
              <p className="mt-0.5 wrap-anywhere text-sm font-medium text-foreground">
                {exportReady.filename}
              </p>
              {exportReadyNote ? (
                <p className="mt-1 text-xs text-muted">{exportReadyNote}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onDismissExport}
              className="min-h-11 shrink-0 px-1 text-sm text-muted underline focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-foreground"
            >
              Dismiss
            </button>
          </div>
          {exportWarnings?.map((warning) => (
            <p key={warning} className="mt-2 text-xs text-foreground" role="note">
              {warning}
            </p>
          ))}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onShare}
              className={exportShared ? mutedButtonClass : primaryButtonClass}
            >
              {exportShared ? '✓ Shared' : 'Save / Share'}
            </button>
            <button type="button" onClick={onDownload} className={outlineButtonClass}>
              {exportDownloaded ? 'Download started' : 'Download'}
            </button>
          </div>
          {canQuickClear && onQuickClear ? (
            <div
              className={`mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3 ${
                showGreenCard ? 'border-success/30' : 'border-border'
              }`}
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">Done with this walk?</p>
                <p className="text-xs text-muted">
                  {savedToRecent
                    ? 'Saved in Recent exports'
                    : 'Save or download above before clearing'}
                </p>
              </div>
              <button
                type="button"
                disabled={clearing}
                onClick={onQuickClear}
                className={promoteClearButton ? primaryButtonClass : outlineButtonClass}
              >
                {clearLabel}
              </button>
            </div>
          ) : null}
        </div>
      ) : savedToRecent && canQuickClear && onQuickClear ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success bg-success-surface px-3 py-2.5">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-success-foreground">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-success" />
              Walk exported
            </p>
            <p className="text-xs text-muted">Saved in Recent exports</p>
          </div>
          <button
            type="button"
            disabled={clearing}
            onClick={onQuickClear}
            className={primaryButtonClass}
          >
            {clearLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}
