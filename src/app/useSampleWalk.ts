import { useCallback, useEffect, useRef, useState } from 'react';
import type { FailedImport } from '../components/FailedImportList';
import { DecodeError } from '../lib/images';
import { PdfExportError, type ExportSnapshot } from '../lib/pdf';
import {
  SAMPLE_WALK_ID,
  createSampleWalkSession,
  type SampleWalkSession,
} from '../lib/sampleWalk';
import {
  MAX_PHOTOS,
  canAcceptSelection,
  remainingPhotoCapacity,
  type PhotoMark,
  type WalkPhoto,
} from '../types/walk';
import type { AppDeps } from './deps';
import { marksEqual } from './useWalkExport';

export type SampleExportState = {
  exporting: boolean;
  progress: { photosDone: number; totalPhotos: number } | null;
  error: string | null;
  warnings: string[];
  bytes: Uint8Array | null;
  filename: string | null;
  shared: boolean;
  downloaded: boolean;
};

const EMPTY_SAMPLE_EXPORT: SampleExportState = {
  exporting: false,
  progress: null,
  error: null,
  warnings: [],
  bytes: null,
  filename: null,
  shared: false,
  downloaded: false,
};

function fileKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

export type UseSampleWalkOptions = {
  normalizeImageFile: AppDeps['normalizeImageFile'];
  renderWalkPdf: AppDeps['renderWalkPdf'];
  isExternalExportInFlight: () => boolean;
  onScrollTop: () => void;
};

export function useSampleWalk({
  normalizeImageFile,
  renderWalkPdf,
  isExternalExportInFlight,
  onScrollTop,
}: UseSampleWalkOptions) {
  const [session, setSession] = useState<SampleWalkSession | null>(null);
  const sessionKeyRef = useRef<number>(0);
  const importChainRef = useRef<Promise<void>>(Promise.resolve());
  const exportInFlightRef = useRef(false);
  const exportObjectUrlRef = useRef<string | null>(null);

  const [inFlightCount, setInFlightCount] = useState(0);
  const [capacityMessage, setCapacityMessage] = useState<string | null>(null);
  const [failedImports, setFailedImports] = useState<FailedImport[]>([]);
  const [retryingImportKey, setRetryingImportKey] = useState<string | null>(null);
  const [exportState, setExportState] = useState<SampleExportState>(EMPTY_SAMPLE_EXPORT);

  const revokeExportObjectUrl = useCallback(() => {
    if (exportObjectUrlRef.current) {
      URL.revokeObjectURL(exportObjectUrlRef.current);
      exportObjectUrlRef.current = null;
    }
  }, []);

  useEffect(() => revokeExportObjectUrl, [revokeExportObjectUrl]);

  const resetExportArtifact = useCallback(() => {
    revokeExportObjectUrl();
    setExportState(EMPTY_SAMPLE_EXPORT);
  }, [revokeExportObjectUrl]);

  const inSampleMode = session !== null;
  const busy = exportState.exporting || inFlightCount > 0;
  const canReset = Boolean(
    session && (session.modified || Object.values(session.checklist).some(Boolean)),
  );

  const enter = useCallback(() => {
    resetExportArtifact();
    setCapacityMessage(null);
    setFailedImports([]);
    setRetryingImportKey(null);
    const next = createSampleWalkSession();
    sessionKeyRef.current = next.sessionKey;
    setSession(next);
    onScrollTop();
  }, [onScrollTop, resetExportArtifact]);

  const exit = useCallback(() => {
    if (busy) return false;
    resetExportArtifact();
    sessionKeyRef.current = 0;
    setCapacityMessage(null);
    setFailedImports([]);
    setRetryingImportKey(null);
    setSession(null);
    onScrollTop();
    return true;
  }, [busy, onScrollTop, resetExportArtifact]);

  const reset = useCallback(() => {
    if (busy) return false;
    resetExportArtifact();
    setCapacityMessage(null);
    setFailedImports([]);
    setRetryingImportKey(null);
    const next = createSampleWalkSession();
    sessionKeyRef.current = next.sessionKey;
    setSession(next);
    return true;
  }, [busy, resetExportArtifact]);

  const processFilesInOrder = useCallback(
    (files: File[]) => {
      if (!session) return Promise.resolve();
      const selectionCount = files.length;
      const committedSampleCount = session.photos.length;
      const remaining = remainingPhotoCapacity(committedSampleCount);
      if (!canAcceptSelection(selectionCount, committedSampleCount, inFlightCount)) {
        setCapacityMessage(
          `That selection has ${selectionCount} photos but only ${Math.max(
            0,
            remaining - inFlightCount,
          )} spaces remain. Nothing was imported.`,
        );
        return Promise.resolve();
      }
      setCapacityMessage(null);
      const sessionKey = session.sessionKey;
      setInFlightCount((n) => n + selectionCount);
      importChainRef.current = importChainRef.current.then(async () => {
        for (let i = 0; i < files.length; i += 1) {
          const file = files[i]!;
          const key = fileKey(file);
          try {
            const normalized = await normalizeImageFile(file);
            if (sessionKeyRef.current !== sessionKey) continue;
            const id =
              globalThis.crypto?.randomUUID?.() ?? `sample-added-${Date.now()}-${i}`;
            setSession((prev) => {
              if (!prev || prev.sessionKey !== sessionKey) return prev;
              if (prev.photos.length >= MAX_PHOTOS) return prev;
              const added: WalkPhoto = {
                id,
                walkId: SAMPLE_WALK_ID,
                blob: normalized.blob,
                mimeType: normalized.mimeType,
                width: normalized.width,
                height: normalized.height,
                note: '',
                createdAt: Date.now(),
                order: prev.photos.length,
              };
              return {
                ...prev,
                modified: true,
                checklist: { ...prev.checklist, addPhoto: true },
                photos: [...prev.photos, added],
              };
            });
            setFailedImports((prev) => prev.filter((f) => f.key !== key));
          } catch (err) {
            if (sessionKeyRef.current !== sessionKey) continue;
            const message =
              err instanceof DecodeError
                ? err.message
                : err instanceof Error
                  ? err.message
                  : 'Import failed';
            setFailedImports((prev) => {
              const without = prev.filter((f) => f.key !== key);
              return [...without, { key, name: file.name, file, message }];
            });
          } finally {
            setInFlightCount((n) => Math.max(0, n - 1));
          }
        }
      });
      return importChainRef.current;
    },
    [session, inFlightCount, normalizeImageFile],
  );

  const selectFiles = useCallback(
    (fileList: FileList | null, blocked: boolean) => {
      if (blocked || exportState.exporting || !fileList || fileList.length === 0) return;
      void processFilesInOrder(Array.from(fileList));
    },
    [exportState.exporting, processFilesInOrder],
  );

  const retryFailedImport = useCallback(
    (key: string, blocked: boolean) => {
      const item = failedImports.find((f) => f.key === key);
      if (!item || !session || blocked || exportState.exporting) return;
      if (session.photos.length + inFlightCount >= MAX_PHOTOS) return;
      setRetryingImportKey(key);
      void processFilesInOrder([item.file]).finally(() => setRetryingImportKey(null));
    },
    [failedImports, session, exportState.exporting, inFlightCount, processFilesInOrder],
  );

  const updateJobId = useCallback((value: string) => {
    setSession((prev) =>
      prev
        ? {
            ...prev,
            modified: true,
            walk: { ...prev.walk, jobId: value, updatedAt: Date.now() },
          }
        : prev,
    );
  }, []);

  const updateNote = useCallback((photoId: string, note: string) => {
    setSession((prev) =>
      prev
        ? {
            ...prev,
            modified: true,
            checklist: { ...prev.checklist, note: true },
            photos: prev.photos.map((p) => (p.id === photoId ? { ...p, note } : p)),
          }
        : prev,
    );
  }, []);

  const saveMarks = useCallback((photoId: string, nextMarks: PhotoMark[]) => {
    const normalizedMarks = nextMarks.length > 0 ? nextMarks.map((m) => ({ ...m })) : undefined;
    setSession((prev) => {
      if (!prev) return prev;
      const target = prev.photos.find((p) => p.id === photoId);
      if (!target || marksEqual(target.marks, normalizedMarks)) return prev;
      return {
        ...prev,
        modified: true,
        checklist: { ...prev.checklist, editPhoto: true },
        photos: prev.photos.map((p) => {
          if (p.id !== photoId) return p;
          const next = { ...p };
          if (normalizedMarks) next.marks = normalizedMarks;
          else delete next.marks;
          return next;
        }),
      };
    });
  }, []);

  const removePhoto = useCallback((photoId: string) => {
    setSession((prev) =>
      prev
        ? {
            ...prev,
            modified: true,
            checklist: { ...prev.checklist, deletePhoto: true },
            photos: prev.photos
              .filter((p) => p.id !== photoId)
              .map((p, index) => ({ ...p, order: index })),
          }
        : prev,
    );
  }, []);

  const reorderPhotos = useCallback((orderedPhotoIds: string[]) => {
    setSession((prev) => {
      if (!prev) return prev;
      const currentSorted = [...prev.photos].sort((a, b) => a.order - b.order);
      if (
        orderedPhotoIds.length !== currentSorted.length ||
        orderedPhotoIds.every((id, index) => currentSorted[index]?.id === id)
      ) {
        return prev;
      }
      const byId = new Map(prev.photos.map((p) => [p.id, p]));
      const next: WalkPhoto[] = [];
      for (let i = 0; i < orderedPhotoIds.length; i += 1) {
        const photo = byId.get(orderedPhotoIds[i]!);
        if (!photo) return prev;
        next.push(photo.order === i ? photo : { ...photo, order: i });
      }
      return {
        ...prev,
        modified: true,
        checklist: { ...prev.checklist, movePhoto: true },
        photos: next,
      };
    });
  }, []);

  const runExport = useCallback(async () => {
    if (
      !session ||
      session.photos.length === 0 ||
      inFlightCount > 0 ||
      exportInFlightRef.current ||
      isExternalExportInFlight()
    ) {
      return;
    }
    const exportSessionKey = session.sessionKey;
    exportInFlightRef.current = true;
    resetExportArtifact();
    setExportState({ ...EMPTY_SAMPLE_EXPORT, exporting: true });
    onScrollTop();

    try {
      const sortedPhotos = [...session.photos].sort((a, b) => a.order - b.order);
      const snapshot: ExportSnapshot = {
        jobId: session.walk.jobId,
        walkCreatedAt: session.walk.createdAt,
        photos: await Promise.all(
          sortedPhotos.map(async (p) => ({
            order: p.order + 1,
            jpegBytes: await p.blob.arrayBuffer(),
            width: p.width,
            height: p.height,
            note: p.note,
            ...(p.marks && p.marks.length > 0 ? { marks: p.marks } : {}),
          })),
        ),
      };

      const result = await renderWalkPdf(snapshot, (info) =>
        setExportState((cur) => ({ ...cur, progress: info })),
      );
      if (sessionKeyRef.current !== exportSessionKey) return;
      setSession((prev) =>
        prev && prev.sessionKey === exportSessionKey
          ? { ...prev, checklist: { ...prev.checklist, exportPdf: true } }
          : prev,
      );
      setExportState({
        exporting: false,
        progress: null,
        error: null,
        warnings: [...(result.warnings ?? [])],
        bytes: result.bytes,
        filename: result.filename,
        shared: false,
        downloaded: false,
      });
    } catch (err) {
      if (err instanceof PdfExportError && err.code === 'worker') return;
      setExportState((cur) => ({
        ...cur,
        exporting: false,
        progress: null,
        error: err instanceof Error ? err.message : 'Export failed',
      }));
    } finally {
      exportInFlightRef.current = false;
      setExportState((cur) => (cur.exporting ? { ...cur, exporting: false } : cur));
    }
  }, [session, inFlightCount, isExternalExportInFlight, onScrollTop, renderWalkPdf, resetExportArtifact]);

  const downloadExport = useCallback(() => {
    if (!exportState.bytes || !exportState.filename) return;
    revokeExportObjectUrl();
    const url = URL.createObjectURL(
      new Blob([new Uint8Array(exportState.bytes)], { type: 'application/pdf' }),
    );
    exportObjectUrlRef.current = url;
    const a = document.createElement('a');
    a.href = url;
    a.download = exportState.filename;
    a.click();
    setExportState((cur) => ({ ...cur, downloaded: true }));
  }, [exportState.bytes, exportState.filename, revokeExportObjectUrl]);

  const shareExport = useCallback(async () => {
    if (!exportState.bytes || !exportState.filename) return;
    const file = new File([new Uint8Array(exportState.bytes)], exportState.filename, {
      type: 'application/pdf',
    });
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
        setExportState((cur) => ({ ...cur, shared: true }));
      } else {
        throw new Error('share unavailable');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      downloadExport();
    }
  }, [exportState.bytes, exportState.filename, downloadExport]);

  return {
    session,
    inSampleMode,
    busy,
    canReset,
    inFlightCount,
    capacityMessage,
    failedImports,
    retryingImportKey,
    exportState,
    enter,
    exit,
    reset,
    selectFiles,
    retryFailedImport,
    updateJobId,
    updateNote,
    saveMarks,
    removePhoto,
    reorderPhotos,
    runExport,
    shareExport,
    downloadExport,
    resetExportArtifact,
  };
}
