import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExportEdit, RecentExport, WalkStore } from '../lib/db';
import { PdfExportError, type ExportSnapshot } from '../lib/pdf';
import type { HydrationResult, PhotoMark, Walk, WalkPhoto } from '../types/walk';
import type { AppDeps } from './deps';

export type PostExportState = {
  savedToRecent: boolean;
  shared: boolean;
  downloaded: boolean;
};

export type ExportArtifactSnapshot = {
  exportBytes: Uint8Array | null;
  exportFilename: string | null;
  exportWarnings: string[];
  postExport: PostExportState;
};

export function marksEqual(a?: PhotoMark[], b?: PhotoMark[]): boolean {
  const listA = a ?? [];
  const listB = b ?? [];
  if (listA.length !== listB.length) return false;
  return listA.every((mA, i) => {
    const mB = listB[i]!;
    if (mA.id !== mB.id || mA.kind !== mB.kind || mA.color !== mB.color) return false;
    if (mA.kind === 'line' || mA.kind === 'arrow') {
      return mB.kind === mA.kind && mA.x1 === mB.x1 && mA.y1 === mB.y1 && mA.x2 === mB.x2 && mA.y2 === mB.y2;
    }
    if (mA.kind === 'circle') {
      return mB.kind === 'circle' && mA.cx === mB.cx && mA.cy === mB.cy && mA.rx === mB.rx && mA.ry === mB.ry;
    }
    return mB.kind === 'text' && mA.x === mB.x && mA.y === mB.y && mA.text === mB.text;
  });
}

export function walkMatchesRecentExport(
  walk: Walk,
  photos: WalkPhoto[],
  entry: RecentExport,
): boolean {
  if (entry.walk.id !== walk.id || entry.walk.jobId !== walk.jobId || entry.photos.length !== photos.length) {
    return false;
  }
  const currentSorted = [...photos].sort((a, b) => a.order - b.order);
  const exportedSorted = [...entry.photos].sort((a, b) => a.order - b.order);
  return currentSorted.every((cur, i) => {
    const exp = exportedSorted[i]!;
    return cur.id === exp.id && cur.order === exp.order && cur.note === exp.note && marksEqual(cur.marks, exp.marks);
  });
}

async function buildExportSnapshot(
  walk: Walk,
  photos: WalkPhoto[],
  jobIdInput: string,
  getPendingNote: (photoId: string) => string | undefined,
): Promise<{ snapshotPhotos: WalkPhoto[]; snapshot: ExportSnapshot }> {
  const snapshotPhotos = [...photos]
    .sort((a, b) => a.order - b.order)
    .map((p) => ({
      ...p,
      note: getPendingNote(p.id) ?? p.note,
    }));
  const snapshot: ExportSnapshot = {
    jobId: jobIdInput,
    walkCreatedAt: walk.createdAt,
    photos: await Promise.all(
      snapshotPhotos.map(async (p) => ({
        order: p.order + 1,
        jpegBytes: await p.blob.arrayBuffer(),
        width: p.width,
        height: p.height,
        note: p.note,
        ...(p.marks && p.marks.length > 0 ? { marks: p.marks } : {}),
      })),
    ),
  };
  return { snapshotPhotos, snapshot };
}

export type UseWalkExportOptions = {
  getStore: () => WalkStore | null;
  renderWalkPdf: AppDeps['renderWalkPdf'];
};

export type RunExportParams = {
  walk: Walk | null;
  photos: WalkPhoto[];
  jobIdInput: string;
  exportEdit: ExportEdit | undefined;
  recovery?: boolean;
  getPendingNote: (photoId: string) => string | undefined;
  flushPendingNotes: () => Promise<void>;
  onEditFinished: (next: HydrationResult, edit: ExportEdit) => void;
  onPostExportSuccess: () => void;
};

export type WalkExport = {
  exporting: boolean;
  exportProgress: { photosDone: number; totalPhotos: number } | null;
  exportError: string | null;
  exportWarnings: string[];
  exportFilename: string | null;
  isRecoveryExport: boolean;
  postExport: PostExportState | null;
  isInFlight: () => boolean;
  runExport: (params: RunExportParams) => Promise<void>;
  share: () => Promise<void>;
  download: () => void;
  resetArtifact: () => void;
  clearPostExport: () => void;
  markHydratedExported: (matched: boolean) => void;
  captureSnapshot: () => ExportArtifactSnapshot | null;
  restoreSnapshot: (snapshot: ExportArtifactSnapshot) => void;
};

export function useWalkExport({ getStore, renderWalkPdf }: UseWalkExportOptions): WalkExport {
  const exportInFlightRef = useRef(false);
  const exportObjectUrlRef = useRef<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{
    photosDone: number;
    totalPhotos: number;
  } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportWarnings, setExportWarnings] = useState<string[]>([]);
  const [exportBytes, setExportBytes] = useState<Uint8Array | null>(null);
  const [exportFilename, setExportFilename] = useState<string | null>(null);
  const [isRecoveryExport, setIsRecoveryExport] = useState(false);
  const [postExport, setPostExport] = useState<PostExportState | null>(null);

  const revokeObjectUrl = useCallback(() => {
    if (exportObjectUrlRef.current) {
      URL.revokeObjectURL(exportObjectUrlRef.current);
      exportObjectUrlRef.current = null;
    }
  }, []);

  useEffect(() => revokeObjectUrl, [revokeObjectUrl]);

  const resetArtifact = useCallback(() => {
    revokeObjectUrl();
    setExportBytes(null);
    setExportFilename(null);
    setExportError(null);
    setExportProgress(null);
    setExportWarnings([]);
    setIsRecoveryExport(false);
  }, [revokeObjectUrl]);

  const clearPostExport = useCallback(() => {
    setPostExport(null);
  }, []);

  const markHydratedExported = useCallback((matched: boolean) => {
    setPostExport(matched ? { savedToRecent: true, shared: false, downloaded: false } : null);
  }, []);

  const captureSnapshot = useCallback((): ExportArtifactSnapshot | null => {
    if (!postExport) return null;
    return {
      exportBytes,
      exportFilename,
      exportWarnings: [...exportWarnings],
      postExport: { ...postExport },
    };
  }, [exportBytes, exportFilename, exportWarnings, postExport]);

  const restoreSnapshot = useCallback((snapshot: ExportArtifactSnapshot) => {
    setPostExport(snapshot.postExport);
    setExportBytes(snapshot.exportBytes);
    setExportFilename(snapshot.exportFilename);
    setExportWarnings(snapshot.exportWarnings);
  }, []);

  const isInFlight = useCallback(() => exportInFlightRef.current, []);

  const runExport = useCallback(
    async ({
      walk,
      photos,
      jobIdInput,
      exportEdit,
      recovery = false,
      getPendingNote,
      flushPendingNotes,
      onEditFinished,
      onPostExportSuccess,
    }: RunExportParams) => {
      if (!walk || photos.length === 0 || exportInFlightRef.current) return;
      exportInFlightRef.current = true;
      setExporting(true);
      resetArtifact();
      setIsRecoveryExport(recovery);

      try {
        // buildExportSnapshot reads pending notes synchronously before any await,
        // so flushing immediately afterwards still exports the latest typed text.
        const [{ snapshotPhotos, snapshot }] = await Promise.all([
          buildExportSnapshot(walk, photos, jobIdInput, getPendingNote),
          recovery ? Promise.resolve() : flushPendingNotes(),
        ]);

        const result = await renderWalkPdf(snapshot, (info) => setExportProgress(info));
        const warnings = [...(result.warnings ?? [])];
        const artifact = {
          filename: result.filename,
          pdf: new Blob([new Uint8Array(result.bytes)], { type: 'application/pdf' }),
        };
        let savedToRecent = false;
        const store = getStore()!;
        if (exportEdit && !recovery) {
          try {
            const next = await store.finishExportEdit(artifact);
            onEditFinished(next, exportEdit);
          } catch {
            // Storage refused the replacement (e.g. quota): keep the edit
            // session and the previous entry intact, but still expose the
            // rendered PDF so the user can keep a copy outside the app.
            warnings.push(
              'Could not save the corrected export to Recent exports. Download it to keep a copy.',
            );
          }
        } else if (!recovery) {
          try {
            await store.saveRecentExport({
              ...artifact,
              walk: { ...walk, jobId: jobIdInput },
              photos: snapshotPhotos,
            });
            savedToRecent = true;
          } catch {
            warnings.push('Could not save this PDF to Recent exports. Download it to keep a copy.');
          }
        }
        setExportBytes(result.bytes);
        setExportFilename(result.filename);
        setExportWarnings(warnings);
        if (!exportEdit && !recovery) {
          setPostExport({ savedToRecent, shared: false, downloaded: false });
          onPostExportSuccess();
        }
      } catch (err) {
        if (err instanceof PdfExportError && err.code === 'worker') return;
        setExportError(err instanceof Error ? err.message : 'Export failed');
      } finally {
        exportInFlightRef.current = false;
        setExporting(false);
      }
    },
    [getStore, renderWalkPdf, resetArtifact],
  );

  const download = useCallback(() => {
    if (!exportBytes || !exportFilename) return;
    revokeObjectUrl();
    const url = URL.createObjectURL(
      new Blob([new Uint8Array(exportBytes)], { type: 'application/pdf' }),
    );
    exportObjectUrlRef.current = url;
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFilename;
    a.click();
    setPostExport((prev) => (prev ? { ...prev, downloaded: true } : prev));
  }, [exportBytes, exportFilename, revokeObjectUrl]);

  const share = useCallback(async () => {
    if (!exportBytes || !exportFilename) return;
    const file = new File([new Uint8Array(exportBytes)], exportFilename, {
      type: 'application/pdf',
    });
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
        setPostExport((prev) => (prev ? { ...prev, shared: true } : prev));
      } else {
        throw new Error('share unavailable');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      download();
    }
  }, [exportBytes, exportFilename, download]);

  return {
    exporting,
    exportProgress,
    exportError,
    exportWarnings,
    exportFilename,
    isRecoveryExport,
    postExport,
    isInFlight,
    runExport,
    share,
    download,
    resetArtifact,
    clearPostExport,
    markHydratedExported,
    captureSnapshot,
    restoreSnapshot,
  };
}
