import { Actions } from '../components/Actions';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  MAX_PARKED_DRAFTS,
  StorageError,
  type ExportEdit,
  type RecentExport,
  type ParkedDraft,
  type SwitchWalkOptions,
  type WalkStore,
} from '../lib/db';
import { DecodeError } from '../lib/images';
import { PdfExportError, type ExportSnapshot } from '../lib/pdf';
import { CaptureControls } from '../components/CaptureControls';
import { CapacityIndicator } from '../components/CapacityIndicator';
import { ExportControls } from '../components/ExportControls';
import {
  FailedImportList,
  type FailedImport,
} from '../components/FailedImportList';
import { JobIdField } from '../components/JobIdField';
import { PauseResumeControls } from '../components/PauseResumeControls';
import { PhotoMarkupDialog } from '../components/PhotoMarkupDialog';
import { PhotoQueue } from '../components/PhotoQueue';
import { RecentExportsDialog, openExport } from '../components/RecentExportsDialog';
import { ReadOnlyBanner } from '../components/ReadOnlyBanner';
import { SaveStatusBanner } from '../components/SaveStatusBanner';
import { ThemeToggle } from '../components/ThemeToggle';
import { WalkSwitchDialog, type WalkPrompt } from '../components/WalkSwitchDialog';
import {
  MAX_PHOTOS,
  canAcceptSelection,
  remainingPhotoCapacity,
  type HydrationResult,
  type PhotoMark,
  type SaveState,
  type Walk,
  type WalkPhoto,
} from '../types/walk';
import type { AppDeps } from './deps';

const NOTE_DEBOUNCE_MS = 400;

type PendingNoteEdit = {
  note: string;
  previous: string;
  version: number;
  timer: ReturnType<typeof setTimeout>;
};

type PostExportState = {
  savedToRecent: boolean;
  shared: boolean;
  downloaded: boolean;
};

type ClearedWalkSnapshot = {
  walk: Walk;
  photos: WalkPhoto[];
  failedImports: FailedImport[];
  exportBytes: Uint8Array | null;
  exportFilename: string | null;
  exportWarnings: string[];
  postExport: PostExportState;
};

function marksEqual(a?: PhotoMark[], b?: PhotoMark[]): boolean {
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

function walkMatchesRecentExport(walk: Walk, photos: WalkPhoto[], entry: RecentExport): boolean {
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

function fileKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

async function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  return blob.arrayBuffer();
}

type WalkAppProps = {
  deps: AppDeps;
};

export function WalkApp({ deps }: WalkAppProps) {
  const storeRef = useRef<WalkStore | null>(null);
  const storeCleanupRef = useRef<Promise<void>>(Promise.resolve());
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const exportInFlightRef = useRef(false);

  const scrollWalkTo = useCallback((top: number) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (typeof el.scrollTo === 'function') el.scrollTo(0, top);
    el.scrollTop = top;
  }, []);
  const importChainRef = useRef<Promise<void>>(Promise.resolve());

  const [hydrating, setHydrating] = useState(true);
  const [upgradeBlocked, setUpgradeBlocked] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const [walk, setWalk] = useState<Walk | null>(null);
  const [photos, setPhotos] = useState<WalkPhoto[]>([]);
  const [jobIdInput, setJobIdInput] = useState('');
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const saveStateRef = useRef<SaveState>('saved');
  const [saveError, setSaveError] = useState<import('../lib/db').StorageError | undefined>();
  const [inFlightCount, setInFlightCount] = useState(0);
  const [capacityMessage, setCapacityMessage] = useState<string | null>(null);
  const importPhotoIdsRef = useRef(new Map<string, string>());
  const [failedImports, setFailedImports] = useState<FailedImport[]>([]);
  const [retryingImportKey, setRetryingImportKey] = useState<string | null>(null);
  const [removingIds, setRemovingIds] = useState<ReadonlySet<string>>(() => new Set());
  const pendingNotesRef = useRef(new Map<string, PendingNoteEdit>());
  const noteVersionRef = useRef(new Map<string, number>());
  const [pendingNoteCount, setPendingNoteCount] = useState(0);
  const [pauseBusy, setPauseBusy] = useState(false);
  const [retrySaveBusy, setRetrySaveBusy] = useState(false);
  const [walkPrompt, setWalkPrompt] = useState<WalkPrompt | null>(null);
  const [drafts, setDrafts] = useState<ParkedDraft[]>([]);
  const [loadingDrafts, setLoadingDrafts] = useState(false);
  const [switchingWalk, setSwitchingWalk] = useState(false);
  const [walkSwitchError, setWalkSwitchError] = useState<string | null>(null);
  const [recentPrompt, setRecentPrompt] = useState<'history' | 'replace' | 'cancel-edit' | null>(null);
  const [recentExports, setRecentExports] = useState<RecentExport[]>([]);
  const [recentBusy, setRecentBusy] = useState(false);
  const [recentError, setRecentError] = useState<string | null>(null);
  const [exportEdit, setExportEdit] = useState<ExportEdit>();
  const [markingPhotoId, setMarkingPhotoId] = useState<string | null>(null);
  const restorePositionRef = useRef<ExportEdit | undefined>(undefined);
  const suspendedFailuresRef = useRef<FailedImport[]>([]);
  const draftRequestRef = useRef(0);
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
  const [clearedUndo, setClearedUndo] = useState<ClearedWalkSnapshot | null>(null);
  const [undoError, setUndoError] = useState<string | null>(null);
  const exportObjectUrlRef = useRef<string | null>(null);

  const markWalkEdited = useCallback(() => {
    setPostExport(null);
    setClearedUndo(null);
    setUndoError(null);
  }, []);

  useEffect(() => {
    const nextStore = deps.createStore();
    storeRef.current = nextStore;
    let unsub: (() => void) | undefined;

    let cancelled = false;

    const previousCleanup = storeCleanupRef.current;
    const initialization = (async () => {
      await previousCleanup;
      if (cancelled) return;
      const writable = await nextStore.acquireWriterLock();
      if (cancelled) {
        // StrictMode remount: give the lock back so the live store can take it.
        void nextStore.releaseWriterLock();
        return;
      }
      setReadOnly(!writable);
      try {
        const [hydration, edit] = await Promise.all([
          nextStore.hydrate(() => { if (!cancelled) setUpgradeBlocked(true); }),
          nextStore.getExportEdit(),
        ]);
        if (cancelled) return;
        setExportEdit(edit);
        if (hydration.status === 'ok') {
          setWalk(hydration.walk);
          setPhotos(hydration.photos);
          setJobIdInput(hydration.walk.jobId);
          if (!edit) {
            const recent = await nextStore
              .getRecentExport(hydration.walk.id)
              .catch(() => undefined);
            if (cancelled) return;
            const matchedExport = Boolean(
              recent && walkMatchesRecentExport(hydration.walk, hydration.photos, recent),
            );
            setPostExport(
              matchedExport ? { savedToRecent: true, shared: false, downloaded: false } : null,
            );
          }
        }
        unsub = nextStore.subscribeSaveState((state, err) => {
          if (!cancelled) {
            saveStateRef.current = state;
            setSaveState(state);
            setSaveError(err);
          }
        });
      } catch (err) {
        if (!cancelled) {
          saveStateRef.current = 'save-failed';
          setSaveState('save-failed');
          setSaveError(
            err instanceof StorageError
              ? err
              : new StorageError('unknown', err instanceof Error ? err.message : String(err)),
          );
        }
      } finally {
        if (!cancelled) {
          setUpgradeBlocked(false);
          setHydrating(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      unsub?.();
      for (const entry of pendingNotesRef.current.values()) {
        clearTimeout(entry.timer);
      }
      pendingNotesRef.current.clear();
      storeCleanupRef.current = initialization.then(() => nextStore.releaseWriterLock());
      if (exportObjectUrlRef.current) URL.revokeObjectURL(exportObjectUrlRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount once per store instance
  }, [deps]);

  useLayoutEffect(() => {
    const position = restorePositionRef.current;
    if (!position) return;
    restorePositionRef.current = undefined;
    const container = scrollContainerRef.current;
    if (!container) return;
    const photo = position.photoId
      ? container.querySelector<HTMLElement>(`[data-photo-id="${CSS.escape(position.photoId)}"]`)
      : null;
    const containerTop = container.getBoundingClientRect().top;
    const top = photo
      ? container.scrollTop + (photo.getBoundingClientRect().top - containerTop) - (position.photoOffset ?? 0)
      : position.scrollY;
    scrollWalkTo(top);
  }, [walk, scrollWalkTo]);

  const committedCount = photos.length;
  const additionsBlocked =
    readOnly ||
    saveState === 'save-failed' ||
    walk?.status === 'paused' ||
    committedCount + inFlightCount >= MAX_PHOTOS;

  // Mutual exclusion (playbook: prevent import/export/clear races; disable
  // mutations during snapshot/export for this MVP).
  const exportLocked = inFlightCount > 0 || switchingWalk || removingIds.size > 0;
  const mutationsLocked =
    exporting ||
    walkPrompt !== null ||
    recentPrompt !== null ||
    switchingWalk ||
    markingPhotoId !== null;
  // Block non-retry switches/edit transitions on 'save-failed', not transient
  // 'unsaved' flushes: note blur flushes synchronously on pointerdown before
  // click, and the store's single save queue orders transitions behind saves.
  const writeBusy = readOnly || exportLocked || pauseBusy || retrySaveBusy || saveState === 'save-failed';
  // Cancel edit stays available on 'save-failed': the discard path is the
  // escape hatch that keeps the interrupted walk reachable.
  const cancelEditLocked = readOnly || exportLocked || pauseBusy || retrySaveBusy;
  const walkSwitchLocked = writeBusy || mutationsLocked || !!exportEdit;
  const hasCurrentWork = !!walk || jobIdInput.trim() !== '' || failedImports.length > 0;

  const captureDisabledReason = useMemo(() => {
    if (readOnly) return 'This tab is read-only.';
    if (saveState === 'save-failed') return 'Saving failed — retry save or use recovery export.';
    if (walk?.status === 'paused') return 'Walk is paused. Resume to add photos.';
    if (committedCount + inFlightCount >= MAX_PHOTOS) {
      return `At the ${MAX_PHOTOS}-photo limit. Remove a photo to free a space.`;
    }
    return undefined;
  }, [readOnly, saveState, walk?.status, committedCount, inFlightCount]);

  const ensureWalk = useCallback(async (): Promise<Walk> => {
    const s = storeRef.current!;
    if (walk) return walk;
    const created = await s.createWalk(jobIdInput);
    setWalk(created);
    return created;
  }, [walk, jobIdInput]);

  const persistJobId = useCallback(
    (value: string) => {
      if (readOnly || !storeRef.current) return;
      // No walk yet: keep the value in state; ensureWalk() creates the walk
      // with it. The header shows 'Unsaved changes' for this pre-walk case.
      if (!walk) return;
      // Persist immediately (no debounce): the save queue is cheap for
      // metadata, and an immediate 'unsaved' keeps the indicator honest.
      void storeRef.current
        .updateJobId(value)
        .then(() => setWalk((w) => (w ? { ...w, jobId: value } : w)))
        .catch(() => undefined);
    },
    [readOnly, walk],
  );

  const handleJobIdChange = (value: string) => {
    markWalkEdited();
    setJobIdInput(value);
    persistJobId(value);
  };

  const importOne = useCallback(
    async (file: File, nextOrder: number) => {
      const s = storeRef.current!;
      const normalized = await deps.normalizeImageFile(file);
      const id = globalThis.crypto?.randomUUID?.() ?? `photo-${Date.now()}-${nextOrder}`;
      importPhotoIdsRef.current.set(fileKey(file), id);
      const saved = await s.appendPhoto({
        id,
        blob: normalized.blob,
        mimeType: normalized.mimeType,
        width: normalized.width,
        height: normalized.height,
        note: '',
        createdAt: Date.now(),
        order: nextOrder,
      });
      importPhotoIdsRef.current.delete(fileKey(file));
      setPhotos((prev) => [...prev, saved].sort((a, b) => a.order - b.order));
      setWalk((w) => (w ? { ...w, updatedAt: Date.now() } : w));
    },
    [deps],
  );

  const processFilesInOrder = useCallback(
    (files: File[]) => {
      const s = storeRef.current;
      if (!s || readOnly) return;

      const selectionCount = files.length;
      const remaining = remainingPhotoCapacity(committedCount);
      if (!canAcceptSelection(selectionCount, committedCount, inFlightCount)) {
        setCapacityMessage(
          `That selection has ${selectionCount} photos but only ${Math.max(
            0,
            remaining - inFlightCount,
          )} spaces remain. Nothing was imported.`,
        );
        return Promise.resolve();
      }
      setCapacityMessage(null);
      markWalkEdited();

      setInFlightCount((n) => n + selectionCount);
      importChainRef.current = importChainRef.current.then(async () => {
        try {
          await ensureWalk();
          const s = storeRef.current!;
          for (let i = 0; i < files.length; i += 1) {
            const file = files[i]!;
            const key = fileKey(file);
            try {
              const order = await s.countPhotos();
              await importOne(file, order);
              setFailedImports((prev) => prev.filter((f) => f.key !== key));
            } catch (err) {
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
        } catch {
          setInFlightCount((n) => Math.max(0, n - selectionCount));
        }
      });
      return importChainRef.current;
    },
    [readOnly, committedCount, inFlightCount, ensureWalk, importOne, markWalkEdited],
  );

  const handleFileSelection = (fileList: FileList | null) => {
    if (mutationsLocked || !fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    processFilesInOrder(files);
  };

  const retryFailedImport = (key: string) => {
    const item = failedImports.find((f) => f.key === key);
    if (!item || readOnly || additionsBlocked || mutationsLocked) return;
    setRetryingImportKey(key);
    void processFilesInOrder([item.file])?.finally(() => setRetryingImportKey(null));
  };

  const syncPendingNoteCount = useCallback(() => {
    setPendingNoteCount(pendingNotesRef.current.size);
  }, []);

  const clearAllPendingNotes = useCallback(() => {
    for (const entry of pendingNotesRef.current.values()) {
      clearTimeout(entry.timer);
    }
    pendingNotesRef.current.clear();
    noteVersionRef.current.clear();
    setPendingNoteCount(0);
  }, []);

  const cancelPendingNote = useCallback(
    (photoId: string) => {
      const entry = pendingNotesRef.current.get(photoId);
      if (entry) {
        clearTimeout(entry.timer);
        pendingNotesRef.current.delete(photoId);
        syncPendingNoteCount();
      }
      noteVersionRef.current.set(photoId, (noteVersionRef.current.get(photoId) ?? 0) + 1);
    },
    [syncPendingNoteCount],
  );

  const commitNoteToStore = useCallback(
    (photoId: string, note: string, previous: string, version: number): Promise<void> => {
      const store = storeRef.current;
      if (!store) return Promise.resolve();
      return store.updateNote(photoId, note).catch((err) => {
        // Precondition miss (photo removed elsewhere/earlier): revert only if
        // no newer edit superseded this write.
        if (err instanceof StorageError && err.precondition) {
          if (noteVersionRef.current.get(photoId) === version) {
            setPhotos((cur) =>
              cur.map((p) => (p.id === photoId ? { ...p, note: previous } : p)),
            );
          }
        }
      });
    },
    [],
  );

  const flushPendingNote = useCallback(
    (photoId: string): Promise<void> => {
      const entry = pendingNotesRef.current.get(photoId);
      if (!entry) return Promise.resolve();
      clearTimeout(entry.timer);
      pendingNotesRef.current.delete(photoId);
      syncPendingNoteCount();
      return commitNoteToStore(photoId, entry.note, entry.previous, entry.version);
    },
    [commitNoteToStore, syncPendingNoteCount],
  );

  const flushAllPendingNotes = useCallback((): Promise<void> => {
    const entries = Array.from(pendingNotesRef.current.entries());
    if (entries.length === 0) return Promise.resolve();
    for (const [, entry] of entries) {
      clearTimeout(entry.timer);
    }
    pendingNotesRef.current.clear();
    syncPendingNoteCount();
    return Promise.all(
      entries.map(([photoId, entry]) =>
        commitNoteToStore(photoId, entry.note, entry.previous, entry.version),
      ),
    ).then(() => undefined);
  }, [commitNoteToStore, syncPendingNoteCount]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushAllPendingNotes();
      }
    };
    const onPageHide = () => {
      void flushAllPendingNotes();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [flushAllPendingNotes]);

  const handleNoteChange = (photoId: string, note: string) => {
    if (readOnly || mutationsLocked || !storeRef.current) return;
    markWalkEdited();
    const version = (noteVersionRef.current.get(photoId) ?? 0) + 1;
    noteVersionRef.current.set(photoId, version);
    const existing = pendingNotesRef.current.get(photoId);
    const previous = existing ? existing.previous : (photos.find((p) => p.id === photoId)?.note ?? '');
    setPhotos((prev) => prev.map((p) => (p.id === photoId ? { ...p, note } : p)));
    if (existing) clearTimeout(existing.timer);
    const timer = setTimeout(() => {
      void flushPendingNote(photoId);
    }, NOTE_DEBOUNCE_MS);
    pendingNotesRef.current.set(photoId, { note, previous, version, timer });
    syncPendingNoteCount();
  };

  const handleNoteBlur = (photoId: string) => {
    void flushPendingNote(photoId);
  };

  const handleRemove = async (photoId: string) => {
    if (readOnly || !storeRef.current) return;
    markWalkEdited();
    cancelPendingNote(photoId);
    setRemovingIds((prev) => {
      const next = new Set(prev);
      next.add(photoId);
      return next;
    });
    try {
      const remaining = await storeRef.current.removePhoto(photoId);
      // Merge, don't replace: preserve surviving in-memory Blob references and
      // any newer note or mark edits queued while the removal was pending.
      setPhotos((prev) =>
        remaining.map((r) => {
          const newer = prev.find((p) => p.id === r.id);
          return newer
            ? { ...r, blob: newer.blob, note: newer.note, ...(newer.marks ? { marks: newer.marks } : {}) }
            : r;
        }),
      );
    } finally {
      setRemovingIds((prev) => {
        const next = new Set(prev);
        next.delete(photoId);
        return next;
      });
    }
  };

  const reorderDisabled =
    readOnly ||
    mutationsLocked ||
    saveState === 'save-failed' ||
    inFlightCount > 0 ||
    removingIds.size > 0;

  const handleReorderPhotos = (orderedPhotoIds: string[]) => {
    if (reorderDisabled || !storeRef.current) return;
    const currentSorted = [...photos].sort((a, b) => a.order - b.order);
    if (
      orderedPhotoIds.length !== currentSorted.length ||
      orderedPhotoIds.every((id, index) => currentSorted[index]?.id === id)
    ) {
      return;
    }
    markWalkEdited();
    setPhotos((prev) => {
      const byId = new Map(prev.map((p) => [p.id, p]));
      const next: WalkPhoto[] = [];
      for (let i = 0; i < orderedPhotoIds.length; i++) {
        const photo = byId.get(orderedPhotoIds[i]!);
        if (!photo) return prev;
        next.push(photo.order === i ? photo : { ...photo, order: i });
      }
      return next;
    });
    void storeRef.current.reorderPhotos(orderedPhotoIds).catch(async (err) => {
      if (err instanceof StorageError && err.precondition && storeRef.current) {
        const hydration = await storeRef.current.hydrate().catch(() => null);
        if (hydration?.status === 'ok') {
          setWalk(hydration.walk);
          setPhotos(hydration.photos);
        }
      }
    });
  };

  const handleOpenMarkup = (photoId: string) => {
    if (readOnly || mutationsLocked) return;
    setMarkingPhotoId(photoId);
  };

  const handleSaveMarks = (photoId: string, nextMarks: PhotoMark[]) => {
    setMarkingPhotoId(null);
    if (readOnly || !storeRef.current) return;
    markWalkEdited();
    const previousMarks = photos.find((p) => p.id === photoId)?.marks;
    const normalizedMarks = nextMarks.length > 0 ? nextMarks.map((m) => ({ ...m })) : undefined;
    setPhotos((prev) =>
      prev.map((p) => {
        if (p.id !== photoId) return p;
        const next = { ...p };
        if (normalizedMarks) next.marks = normalizedMarks;
        else delete next.marks;
        return next;
      }),
    );
    void storeRef.current.updateMarks(photoId, nextMarks).catch((err) => {
      if (err instanceof StorageError && err.precondition) {
        setPhotos((cur) =>
          cur.map((p) => {
            if (p.id !== photoId) return p;
            const restored = { ...p };
            if (previousMarks) restored.marks = previousMarks;
            else delete restored.marks;
            return restored;
          }),
        );
      }
    });
  };

  const handlePause = async () => {
    if (readOnly || !storeRef.current || !walk) return;
    setPauseBusy(true);
    try {
      if (saveStateRef.current === 'save-failed') {
        // Queue is latched on a storage failure: enqueue without awaiting so
        // setStatus('paused') can fail fast instead of hanging until retry.
        void flushAllPendingNotes();
      } else {
        await flushAllPendingNotes();
      }
      await storeRef.current.setStatus('paused');
      setWalk({ ...walk, status: 'paused' });
    } catch {
      // Queue blocked on a save failure: pause refuses; banner already shows why.
    } finally {
      setPauseBusy(false);
    }
  };

  const handleResume = async () => {
    if (readOnly || !storeRef.current || !walk) return;
    setPauseBusy(true);
    try {
      await storeRef.current.setStatus('active');
      setWalk({ ...walk, status: 'active' });
    } finally {
      setPauseBusy(false);
    }
  };

  const handleRetrySave = async () => {
    if (!storeRef.current) return;
    setRetrySaveBusy(true);
    try {
      void flushAllPendingNotes();
      await storeRef.current.retryPendingSaves();
      // A retried mutation's original caller has already handled the
      // rejection; reconcile visible state from committed data so recovered
      // records actually appear (photos, cleared walks, metadata).
      const hydration = await storeRef.current.hydrate();
      if (hydration.status === 'ok') {
        setWalk(hydration.walk);
        setPhotos(hydration.photos);
        setJobIdInput(hydration.walk.jobId);
        // Match storage retries to their original file, preserving unrelated
        // decode failures without offering to import recovered photos twice.
        const committedIds = new Set(hydration.photos.map((photo) => photo.id));
        const recoveredKeys = new Set<string>();
        for (const [key, id] of importPhotoIdsRef.current) {
          if (committedIds.has(id)) {
            recoveredKeys.add(key);
            importPhotoIdsRef.current.delete(key);
          }
        }
        setFailedImports((current) => current.filter((item) => !recoveredKeys.has(item.key)));
      } else {
        setWalk(null);
        setPhotos([]);
        setFailedImports([]);
      }
    } catch {
      // Banner already shows the failure; keep it.
    } finally {
      setRetrySaveBusy(false);
    }
  };

  const resetExportArtifact = () => {
    if (exportObjectUrlRef.current) {
      URL.revokeObjectURL(exportObjectUrlRef.current);
      exportObjectUrlRef.current = null;
    }
    setExportBytes(null);
    setExportFilename(null);
    setExportError(null);
    setExportProgress(null);
    setExportWarnings([]);
    setIsRecoveryExport(false);
  };

  const showWalk = (next: HydrationResult, unstartedJobId = '', failures: FailedImport[] = []) => {
    clearAllPendingNotes();
    setWalk(next.status === 'ok' ? next.walk : null);
    setPhotos(next.status === 'ok' ? next.photos : []);
    setJobIdInput(next.status === 'ok' ? next.walk.jobId : unstartedJobId);
    importPhotoIdsRef.current.clear();
    setFailedImports(failures);
    setCapacityMessage(null);
    markWalkEdited();
  };

  const restoreWalk = (next: HydrationResult, edit: ExportEdit) => {
    restorePositionRef.current = edit;
    showWalk(next, edit.unstartedJobId, suspendedFailuresRef.current);
    suspendedFailuresRef.current = [];
    setExportEdit(undefined);
  };

  const showRecentExports = async () => {
    setRecentPrompt('history');
    setRecentError(null);
    setRecentBusy(true);
    try {
      setRecentExports(await storeRef.current!.listRecentExports());
    } catch {
      setRecentExports([]);
      setRecentError('Could not load recent exports. Close and try again.');
    } finally {
      setRecentBusy(false);
    }
  };

  const beginExportEdit = async (id: string) => {
    const entry = recentExports.find(({ walk }) => walk.id === id);
    if (!entry || writeBusy || recentBusy || exportEdit) return;
    const container = scrollContainerRef.current;
    const containerTop = container?.getBoundingClientRect().top ?? 0;
    const scrollY = container?.scrollTop ?? 0;
    const photo = container
      ? Array.from(container.querySelectorAll<HTMLElement>('[data-photo-id]'))
          .find((item) => item.getBoundingClientRect().bottom > containerTop)
      : undefined;
    const position = {
      scrollY,
      photoId: scrollY > 0 ? photo?.dataset.photoId : undefined,
      photoOffset: photo ? photo.getBoundingClientRect().top - containerTop : undefined,
      unstartedJobId: walk ? undefined : jobIdInput,
    };
    setRecentBusy(true);
    setRecentError(null);
    try {
      await flushAllPendingNotes();
      const next = await storeRef.current!.beginExportEdit(id, position);
      suspendedFailuresRef.current = failedImports;
      setExportEdit({ ...position, previous: { filename: entry.filename, pdf: entry.pdf } });
      showWalk(next);
      resetExportArtifact();
      setRecentExports([]);
      setRecentPrompt(null);
      scrollWalkTo(0);
    } catch {
      setRecentError('Could not open the export for editing. Try again.');
    } finally {
      setRecentBusy(false);
    }
  };

  const cancelExportEdit = async () => {
    if (!exportEdit || cancelEditLocked || recentBusy) return;
    setRecentBusy(true);
    setRecentError(null);
    try {
      clearAllPendingNotes();
      // A blocked save queue rejects finishExportEdit outright; discard drops
      // the parked edit saves so the interrupted walk stays reachable even
      // when saving keeps failing.
      const next = saveState === 'save-failed'
        ? await storeRef.current!.discardExportEdit()
        : await storeRef.current!.finishExportEdit();
      restoreWalk(next, exportEdit);
      resetExportArtifact();
      setRecentPrompt(null);
    } catch {
      setRecentError('Could not return to the interrupted walk. Try again.');
    } finally {
      setRecentBusy(false);
    }
  };

  const runExport = async (recovery = false) => {
    if (!walk || photos.length === 0 || exportInFlightRef.current) return;
    exportInFlightRef.current = true;
    setExporting(true);
    resetExportArtifact();
    setIsRecoveryExport(recovery);

    try {
      const snapshotPhotos = [...photos]
        .sort((a, b) => a.order - b.order)
        .map((p) => ({
          ...p,
          note: pendingNotesRef.current.get(p.id)?.note ?? p.note,
        }));
      if (!recovery) {
        if (saveStateRef.current === 'save-failed') {
          // Do not hang PDF export behind a blocked save queue; snapshotPhotos
          // already contains the latest note text.
          void flushAllPendingNotes();
        } else {
          await flushAllPendingNotes();
        }
      }
      const snapshot: ExportSnapshot = {
        jobId: jobIdInput,
        walkCreatedAt: walk.createdAt,
        photos: await Promise.all(
          snapshotPhotos.map(async (p) => ({
            order: p.order + 1,
            jpegBytes: await blobToArrayBuffer(p.blob),
            width: p.width,
            height: p.height,
            note: p.note,
            ...(p.marks && p.marks.length > 0 ? { marks: p.marks } : {}),
          })),
        ),
      };

      const result = await deps.renderWalkPdf(snapshot, (info) => setExportProgress(info));
      const warnings = [...(result.warnings ?? [])];
      const artifact = {
        filename: result.filename,
        pdf: new Blob([new Uint8Array(result.bytes)], { type: 'application/pdf' }),
      };
      let savedToRecent = false;
      if (exportEdit && !recovery) {
        try {
          const next = await storeRef.current!.finishExportEdit(artifact);
          restoreWalk(next, exportEdit);
        } catch {
          // Storage refused the replacement (e.g. quota): keep the edit
          // session and the previous entry intact, but still expose the
          // rendered PDF so the user can keep a copy outside the app.
          warnings.push('Could not save the corrected export to Recent exports. Download it to keep a copy.');
        }
      } else if (!recovery) {
        try {
          await storeRef.current!.saveRecentExport({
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
        setClearedUndo(null);
        setUndoError(null);
      }
    } catch (err) {
      if (err instanceof PdfExportError && err.code === 'worker') return;
      setExportError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      exportInFlightRef.current = false;
      setExporting(false);
    }
  };

  const requestExport = () => {
    if (exportEdit) {
      void flushAllPendingNotes();
      setRecentError(null);
      setRecentPrompt('replace');
      return;
    }
    scrollWalkTo(0);
    void runExport();
  };

  const handleShare = async () => {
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
      handleDownload();
    }
  };

  const handleDownload = () => {
    if (!exportBytes || !exportFilename) return;
    if (exportObjectUrlRef.current) URL.revokeObjectURL(exportObjectUrlRef.current);
    const url = URL.createObjectURL(
      new Blob([new Uint8Array(exportBytes)], { type: 'application/pdf' }),
    );
    exportObjectUrlRef.current = url;
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFilename;
    a.click();
    setPostExport((prev) => (prev ? { ...prev, downloaded: true } : prev));
  };

  const dismissWalkPrompt = () => {
    draftRequestRef.current += 1;
    setLoadingDrafts(false);
    setWalkPrompt(null);
    setWalkSwitchError(null);
  };

  const loadDrafts = async () => {
    const store = storeRef.current;
    if (!store) return;
    const request = ++draftRequestRef.current;
    setLoadingDrafts(true);
    setWalkSwitchError(null);
    try {
      const parked = await store.listDrafts();
      if (draftRequestRef.current !== request) return;
      setDrafts(parked);
      return parked;
    } catch {
      if (draftRequestRef.current === request) {
        setDrafts([]);
        setWalkSwitchError('Could not load drafts. Try again.');
      }
    } finally {
      if (draftRequestRef.current === request) setLoadingDrafts(false);
    }
  };

  const switchWalk = async (options: SwitchWalkOptions): Promise<boolean> => {
    const store = storeRef.current;
    if (!store || switchingWalk) return false;
    setSwitchingWalk(true);
    setWalkSwitchError(null);
    setUndoError(null);
    try {
      if (options.current === 'discard') {
        clearAllPendingNotes();
      } else {
        await flushAllPendingNotes();
      }
      const next = await store.switchWalk(options);
      showWalk(next);
      resetExportArtifact();
      dismissWalkPrompt();
      scrollWalkTo(0);
      return true;
    } catch {
      setWalkSwitchError('Could not switch walks. Try again or keep editing.');
      return false;
    } finally {
      setSwitchingWalk(false);
    }
  };

  const exportedToRecent = Boolean(postExport?.savedToRecent && !exportEdit);
  const canInstantClear = exportedToRecent && failedImports.length === 0;

  const handleQuickClear = async () => {
    if (!walk || walkSwitchLocked || !postExport) return;
    if (!canInstantClear) {
      setWalkPrompt({ kind: 'new' });
      return;
    }
    const snapshot: ClearedWalkSnapshot = {
      walk: { ...walk, jobId: jobIdInput },
      photos: photos.map((p) => ({ ...p })),
      failedImports: [...failedImports],
      exportBytes,
      exportFilename,
      exportWarnings: [...exportWarnings],
      postExport: { ...postExport },
    };
    const cleared = await switchWalk({ current: 'discard' });
    if (cleared) {
      setClearedUndo(snapshot);
    } else {
      setWalkSwitchError(null);
      setUndoError('Could not clear this walk. Try again.');
    }
  };

  const handleUndoClear = async () => {
    const store = storeRef.current;
    if (!store || !clearedUndo || switchingWalk || writeBusy || mutationsLocked) return;
    const snapshot = clearedUndo;
    setSwitchingWalk(true);
    setUndoError(null);
    try {
      const restored = await store.restoreWalk(snapshot.walk, snapshot.photos);
      showWalk(restored, '', snapshot.failedImports);
      setPostExport(snapshot.postExport);
      setExportBytes(snapshot.exportBytes);
      setExportFilename(snapshot.exportFilename);
      setExportWarnings(snapshot.exportWarnings);
      scrollWalkTo(0);
    } catch {
      setUndoError('Could not restore the cleared walk. Your PDF is still in Recent exports.');
    } finally {
      setSwitchingWalk(false);
    }
  };

  const parkCurrentWalk = async () => {
    if (walkPrompt?.kind === 'reopen') {
      await switchWalk({ current: 'park', draftId: walkPrompt.draft.id });
      return;
    }
    const parked = await loadDrafts();
    if (!parked) return;
    if (parked.length >= MAX_PARKED_DRAFTS) {
      setWalkPrompt({ kind: 'replace' });
    } else {
      await switchWalk({ current: 'park' });
    }
  };

  if (hydrating) {
    return (
      <main className="walk-page mx-auto flex h-dvh max-w-2xl flex-col overflow-hidden border-x bg-surface px-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6">
        <p className="text-sm">Loading walk…</p>
        <p className="text-sm" role="status">
          {upgradeBlocked ? 'Close or reload any other Punch Lens tabs to finish loading.' : null}
        </p>
      </main>
    );
  }

  const walkStatus = walk?.status ?? 'active';
  // A job ID typed before the walk exists or a debounced note waiting to flush
  // lives only in state — never show 'Saved' for it.
  const effectiveSaveState: SaveState =
    saveState === 'saved' && ((!walk && jobIdInput.trim() !== '') || pendingNoteCount > 0)
      ? 'unsaved'
      : saveState;

  return (
    <main className="walk-page mx-auto flex h-dvh max-w-2xl flex-col overflow-hidden border-x bg-surface">
      <div className="shrink-0 border-b border-border bg-surface px-4 pt-[max(.75rem,env(safe-area-inset-top))] sm:px-6">
        <header className="flex items-center justify-between gap-1 pb-2">
          <div>
            <h1 className="text-xl font-bold tracking-tight">Punch Lens</h1>
            {effectiveSaveState !== 'save-failed' ? (
              <SaveStatusBanner
                saveState={effectiveSaveState}
                exported={exportedToRecent}
                error={saveError}
                onRetry={handleRetrySave}
                onRecoveryExport={() => runExport(true)}
                retrying={retrySaveBusy}
              />
            ) : null}
          </div>
          <nav aria-label="Walk actions" className="walk-toolbar flex items-center gap-1 text-sm">
            <button
              type="button"
              disabled={readOnly || exportLocked || photos.length === 0 || mutationsLocked || (!!exportEdit && writeBusy)}
              onClick={requestExport}
            >
              {exporting ? 'Generating PDF…' : exportEdit ? 'Export Edited PDF' : isRecoveryExport ? 'Recovery export PDF' : 'Export PDF'}
            </button>
            <Actions>
              <button
                type="button"
                disabled={exportEdit ? cancelEditLocked || mutationsLocked : !hasCurrentWork || walkSwitchLocked}
                onClick={() => {
                  if (exportEdit) {
                    setRecentError(null);
                    setRecentPrompt('cancel-edit');
                  } else if (canInstantClear) {
                    void handleQuickClear();
                  } else {
                    setWalkPrompt({ kind: 'new' });
                  }
                }}
              >
                {exportEdit ? 'Cancel edit' : canInstantClear ? 'Clear & start new' : 'New walk'}
              </button>
              <button
                type="button"
                className="disabled:opacity-50"
                disabled={walkSwitchLocked}
                onClick={() => {
                  setWalkPrompt({ kind: 'drafts' });
                  void loadDrafts();
                }}
              >
                Drafts
              </button>
              <button
                type="button"
                className="disabled:opacity-50"
                disabled={mutationsLocked}
                onClick={showRecentExports}
              >
                Recent exports
              </button>
              {walk && walkStatus === 'active' ? (
                <PauseResumeControls
                  status={walkStatus}
                  onPause={handlePause}
                  onResume={handleResume}
                  disabled={readOnly || mutationsLocked}
                  busy={pauseBusy}
                />
              ) : null}

              <ThemeToggle />
              <p className="border-t border-border px-3 py-2 text-xs text-muted">
                Walks are saved only on this device. Keep exported PDFs in Files as a backup.
              </p>
            </Actions>
          </nav>
        </header>
      </div>

      <div
        ref={scrollContainerRef}
        data-testid="walk-scroll-container"
        className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-4 py-3 sm:px-6"
      >
        <div className="flow-root">
          {effectiveSaveState === 'save-failed' ? (
            <SaveStatusBanner
              saveState={effectiveSaveState}
              error={saveError}
              onRetry={handleRetrySave}
              onRecoveryExport={() => runExport(true)}
              retrying={retrySaveBusy}
            />
          ) : null}
          {exportEdit && <p className="mb-2 text-sm font-medium">Editing a recent export</p>}
          {clearedUndo ? (
            <div
              role="status"
              className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-foreground bg-card px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="wrap-anywhere text-sm font-semibold">
                  Cleared {clearedUndo.walk.jobId.trim() || 'walk'}
                </p>
                <p className="text-xs text-muted">Still saved in Recent exports.</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={switchingWalk || writeBusy || mutationsLocked}
                  onClick={() => void handleUndoClear()}
                  className="min-h-11 rounded-md border border-foreground px-3 py-2 text-sm font-medium focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-foreground disabled:opacity-50"
                >
                  Undo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setClearedUndo(null);
                    setUndoError(null);
                  }}
                  className="min-h-11 px-1 text-sm text-muted underline focus:outline focus:outline-2 focus:outline-offset-2 focus:outline-foreground"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ) : null}
          {undoError ? (
            <p className="mb-3 text-sm text-danger-foreground" role="alert">
              {undoError}
            </p>
          ) : null}
          <ExportControls
            exporting={exporting}
            exportProgress={exportProgress}
            exportError={exportError}
            exportReady={exportFilename ? { filename: exportFilename } : null}
            exportWarnings={exportWarnings}
            exportShared={postExport?.shared}
            exportDownloaded={postExport?.downloaded}
            savedToRecent={isRecoveryExport ? false : postExport ? exportedToRecent : undefined}
            canQuickClear={Boolean(walk && postExport && !isRecoveryExport && !exportEdit && !walkSwitchLocked)}
            clearing={switchingWalk}
            onShare={handleShare}
            onDownload={handleDownload}
            onDismissExport={resetExportArtifact}
            onRetryExport={() => isRecoveryExport ? void runExport(true) : requestExport()}
            onQuickClear={() => void handleQuickClear()}
          />

          {readOnly ? <ReadOnlyBanner /> : null}

          <JobIdField value={jobIdInput} onChange={handleJobIdChange} disabled={readOnly || mutationsLocked} />

          <CapacityIndicator committedCount={committedCount} inFlightCount={inFlightCount} />

          {capacityMessage ? (
            <p className="mb-3 border border-foreground px-3 py-2 text-sm" role="alert">
              {capacityMessage}
            </p>
          ) : null}

          <FailedImportList
            failures={failedImports}
            onRetry={retryFailedImport}
            retryingKey={retryingImportKey}
          />

          {walk && walkStatus === 'paused' ? (
            <PauseResumeControls
              status={walkStatus}
              onPause={handlePause}
              onResume={handleResume}
              disabled={readOnly || mutationsLocked}
              busy={pauseBusy}
            />
          ) : null}

          <PhotoQueue
            photos={photos}
            onNoteChange={handleNoteChange}
            onNoteBlur={handleNoteBlur}
            onRemove={handleRemove}
            onMark={handleOpenMarkup}
            onReorder={handleReorderPhotos}
            disabled={readOnly || mutationsLocked}
            reorderDisabled={reorderDisabled}
            removingIds={removingIds}
          />
        </div>
      </div>

      <CaptureControls
        cameraInputRef={cameraRef}
        libraryInputRef={libraryRef}
        scrollContainerRef={scrollContainerRef}
        onCameraChange={handleFileSelection}
        onLibraryChange={handleFileSelection}
        disabled={additionsBlocked || mutationsLocked}
        disabledReason={captureDisabledReason}
      />

      {markingPhotoId ? (() => {
        const target = photos.find((p) => p.id === markingPhotoId);
        if (!target) return null;
        return (
          <PhotoMarkupDialog
            photo={target}
            displayNumber={target.order + 1}
            onSave={handleSaveMarks}
            onClose={() => setMarkingPhotoId(null)}
          />
        );
      })() : null}
      {recentPrompt && (
        <RecentExportsDialog
          mode={recentPrompt}
          entries={recentExports}
          loading={recentBusy}
          error={recentError}
          canEdit={!writeBusy && !exportEdit}
          onEdit={(id) => void beginExportEdit(id)}
          onReplace={(downloadPrevious) => {
            if (!exportEdit || writeBusy || exportInFlightRef.current) return;
            if (downloadPrevious) openExport(exportEdit.previous, true);
            setRecentPrompt(null);
            scrollWalkTo(0);
            void runExport();
          }}
          onCancelEdit={() => void cancelExportEdit()}
          onClose={() => {
            setRecentExports([]);
            setRecentPrompt(null);
          }}
        />
      )}
      {walkPrompt && (
        <WalkSwitchDialog
          prompt={walkPrompt}
          drafts={drafts}
          loading={loadingDrafts}
          busy={switchingWalk}
          error={walkSwitchError}
          canPark={!!walk}
          onOpenDraft={(draft) => {
            if (hasCurrentWork) {
              setWalkSwitchError(null);
              setWalkPrompt({ kind: 'reopen', draft });
            } else {
              void switchWalk({ current: 'none', draftId: draft.id });
            }
          }}
          onPark={parkCurrentWalk}
          onReplace={(replaceDraftId) => void switchWalk({ current: 'park', replaceDraftId })}
          onDiscard={() => void switchWalk({
            current: walk ? 'discard' : 'none',
            draftId: walkPrompt.kind === 'reopen' ? walkPrompt.draft.id : undefined,
          })}
          onRetryDrafts={loadDrafts}
          onCancel={dismissWalkPrompt}
        />
      )}
    </main>
  );
}
