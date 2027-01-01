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
import { isOnboardingDismissed, setOnboardingDismissed } from '../lib/onboarding';
import { CaptureControls } from '../components/CaptureControls';
import { CapacityIndicator } from '../components/CapacityIndicator';
import { ExportControls } from '../components/ExportControls';
import {
  FailedImportList,
  type FailedImport,
} from '../components/FailedImportList';
import { GettingStartedCard } from '../components/GettingStartedCard';
import { JobIdField } from '../components/JobIdField';
import { PauseResumeControls } from '../components/PauseResumeControls';
import { PhotoMarkupDialog } from '../components/PhotoMarkupDialog';
import { PhotoQueue } from '../components/PhotoQueue';
import { RecentExportsDialog, openExport } from '../components/RecentExportsDialog';
import { ReadOnlyBanner } from '../components/ReadOnlyBanner';
import { SampleWalkBanner, SampleWalkBar } from '../components/SampleWalkBanner';
import { SaveStatusBanner } from '../components/SaveStatusBanner';
import { ThemeToggle } from '../components/ThemeToggle';
import { WalkSwitchDialog, type WalkPrompt } from '../components/WalkSwitchDialog';
import {
  MAX_PHOTOS,
  type HydrationResult,
  type PhotoMark,
  type SaveState,
  type Walk,
  type WalkPhoto,
} from '../types/walk';
import type { AppDeps } from './deps';
import { useNoteBuffer } from './useNoteBuffer';
import { usePhotoImports } from './usePhotoImports';
import { useSampleWalk } from './useSampleWalk';
import {
  useWalkExport,
  walkMatchesRecentExport,
  type ExportArtifactSnapshot,
} from './useWalkExport';

type ActiveModal =
  | { kind: 'walk'; prompt: WalkPrompt }
  | { kind: 'recent'; mode: 'history' | 'replace' | 'cancel-edit' }
  | { kind: 'markup'; photoId: string }
  | null;

type ClearedWalkSnapshot = {
  walk: Walk;
  photos: WalkPhoto[];
  failedImports: FailedImport[];
  exportArtifact: ExportArtifactSnapshot;
};

type WalkAppProps = {
  deps: AppDeps;
};

export function WalkApp({ deps }: WalkAppProps) {
  const storeRef = useRef<WalkStore | null>(null);
  const storeCleanupRef = useRef<Promise<void>>(Promise.resolve());
  const cameraRef = useRef<HTMLInputElement>(null);
  const libraryRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const saveStateRef = useRef<SaveState>('saved');
  const restorePositionRef = useRef<ExportEdit | undefined>(undefined);
  const draftRequestRef = useRef(0);

  const scrollWalkTo = useCallback((top: number) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (typeof el.scrollTo === 'function') el.scrollTo(0, top);
    el.scrollTop = top;
  }, []);

  const scrollWalkToTop = useCallback(() => scrollWalkTo(0), [scrollWalkTo]);

  const [hydrating, setHydrating] = useState(true);
  const [upgradeBlocked, setUpgradeBlocked] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const [walk, setWalk] = useState<Walk | null>(null);
  const [photos, setPhotos] = useState<WalkPhoto[]>([]);
  const [jobIdInput, setJobIdInput] = useState('');
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [saveError, setSaveError] = useState<StorageError | undefined>();
  const [removingIds, setRemovingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [pauseBusy, setPauseBusy] = useState(false);
  const [retrySaveBusy, setRetrySaveBusy] = useState(false);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [drafts, setDrafts] = useState<ParkedDraft[]>([]);
  const [loadingDrafts, setLoadingDrafts] = useState(false);
  const [switchingWalk, setSwitchingWalk] = useState(false);
  const [walkSwitchError, setWalkSwitchError] = useState<string | null>(null);
  const [recentExports, setRecentExports] = useState<RecentExport[]>([]);
  const [recentBusy, setRecentBusy] = useState(false);
  const [recentError, setRecentError] = useState<string | null>(null);
  const [exportEdit, setExportEdit] = useState<ExportEdit>();
  const [clearedUndo, setClearedUndo] = useState<ClearedWalkSnapshot | null>(null);
  const [undoError, setUndoError] = useState<string | null>(null);
  const [showGettingStarted, setShowGettingStarted] = useState(false);
  const [onboardingExplicit, setOnboardingExplicit] = useState(false);

  const getStore = useCallback(() => storeRef.current, []);
  const getSaveState = useCallback(() => saveStateRef.current, []);
  const revertNote = useCallback((photoId: string, previousNote: string) => {
    setPhotos((cur) => cur.map((p) => (p.id === photoId ? { ...p, note: previousNote } : p)));
  }, []);
  const handlePhotoImported = useCallback((saved: WalkPhoto) => {
    setPhotos((prev) => [...prev, saved].sort((a, b) => a.order - b.order));
    setWalk((w) => (w ? { ...w, updatedAt: Date.now() } : w));
  }, []);

  const noteBuffer = useNoteBuffer({
    getStore,
    getSaveState,
    onRevertNote: revertNote,
  });

  const walkExport = useWalkExport({
    getStore,
    renderWalkPdf: deps.renderWalkPdf,
  });
  const { clearPostExport, markHydratedExported, resetArtifact } = walkExport;

  const sampleWalk = useSampleWalk({
    normalizeImageFile: deps.normalizeImageFile,
    renderWalkPdf: deps.renderWalkPdf,
    isExternalExportInFlight: walkExport.isInFlight,
    onScrollTop: scrollWalkToTop,
  });
  const { inSampleMode, session: sampleSession, busy: sampleBusy, exportState: sampleExport } = sampleWalk;

  const markWalkEdited = useCallback(() => {
    clearPostExport();
    setClearedUndo(null);
    setUndoError(null);
  }, [clearPostExport]);

  const ensureWalk = useCallback(async (): Promise<Walk> => {
    const s = storeRef.current!;
    if (walk) return walk;
    const created = await s.createWalk(jobIdInput);
    setWalk(created);
    if (!onboardingExplicit) {
      setShowGettingStarted(false);
    }
    return created;
  }, [walk, jobIdInput, onboardingExplicit]);

  const photoImports = usePhotoImports({
    getStore,
    normalizeImageFile: deps.normalizeImageFile,
    committedCount: photos.length,
    readOnly,
    ensureWalk,
    onWalkEdited: markWalkEdited,
    onPhotoImported: handlePhotoImported,
  });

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
        const [hydration, edit, parkedDrafts, recentList] = await Promise.all([
          nextStore.hydrate(() => { if (!cancelled) setUpgradeBlocked(true); }),
          nextStore.getExportEdit(),
          nextStore.listDrafts().catch(() => []),
          nextStore.listRecentExports().catch(() => []),
        ]);
        if (cancelled) return;
        setExportEdit(edit);
        const hasExistingReports =
          hydration.status === 'ok' ||
          Boolean(edit) ||
          parkedDrafts.length > 0 ||
          recentList.length > 0;
        if (!isOnboardingDismissed() && !hasExistingReports) {
          setShowGettingStarted(true);
        }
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
            markHydratedExported(matchedExport);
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
      storeCleanupRef.current = initialization.then(() => nextStore.releaseWriterLock());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount once per store instance
  }, [deps, markHydratedExported]);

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

  const walkPrompt = modal?.kind === 'walk' ? modal.prompt : null;
  const recentPrompt = modal?.kind === 'recent' ? modal.mode : null;
  const markingPhotoId = modal?.kind === 'markup' ? modal.photoId : null;

  const committedCount = photos.length;
  const { inFlightCount, failedImports } = photoImports;
  const { exporting, isRecoveryExport, postExport } = walkExport;

  const additionsBlocked =
    readOnly ||
    saveState === 'save-failed' ||
    walk?.status === 'paused' ||
    committedCount + inFlightCount >= MAX_PHOTOS;

  // Mutual exclusion (playbook: prevent import/export/clear races; disable
  // mutations during snapshot/export for this MVP).
  const exportLocked = inFlightCount > 0 || switchingWalk || removingIds.size > 0;
  const mutationsLocked = exporting || modal !== null || switchingWalk;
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

  const handleFileSelection = (fileList: FileList | null) => {
    photoImports.selectFiles(fileList, mutationsLocked);
  };

  const retryFailedImport = (key: string) => {
    photoImports.retry(key, additionsBlocked || mutationsLocked);
  };

  const handleNoteChange = (photoId: string, note: string) => {
    if (readOnly || mutationsLocked || !storeRef.current) return;
    markWalkEdited();
    const currentNote = photos.find((p) => p.id === photoId)?.note ?? '';
    setPhotos((prev) => prev.map((p) => (p.id === photoId ? { ...p, note } : p)));
    noteBuffer.edit(photoId, note, currentNote);
  };

  const handleRemove = async (photoId: string) => {
    if (readOnly || !storeRef.current) return;
    markWalkEdited();
    noteBuffer.cancel(photoId);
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
    if (inSampleMode) {
      if (sampleBusy || markingPhotoId !== null) return;
      setModal({ kind: 'markup', photoId });
      return;
    }
    if (readOnly || mutationsLocked) return;
    setModal({ kind: 'markup', photoId });
  };

  const handleSaveMarks = (photoId: string, nextMarks: PhotoMark[]) => {
    setModal(null);
    if (inSampleMode) {
      sampleWalk.saveMarks(photoId, nextMarks);
      return;
    }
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
      await noteBuffer.flushAll();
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
      void noteBuffer.flushAll();
      await storeRef.current.retryPendingSaves();
      // A retried mutation's original caller has already handled the
      // rejection; reconcile visible state from committed data so recovered
      // records actually appear (photos, cleared walks, metadata).
      const hydration = await storeRef.current.hydrate();
      if (hydration.status === 'ok') {
        setWalk(hydration.walk);
        setPhotos(hydration.photos);
        setJobIdInput(hydration.walk.jobId);
        photoImports.reconcileRecovered(hydration.photos);
      } else {
        setWalk(null);
        setPhotos([]);
        photoImports.reset();
      }
    } catch {
      // Banner already shows the failure; keep it.
    } finally {
      setRetrySaveBusy(false);
    }
  };

  const showWalk = (next: HydrationResult, unstartedJobId = '', failures: FailedImport[] = []) => {
    noteBuffer.clearAll();
    setWalk(next.status === 'ok' ? next.walk : null);
    setPhotos(next.status === 'ok' ? next.photos : []);
    setJobIdInput(next.status === 'ok' ? next.walk.jobId : unstartedJobId);
    if (next.status === 'ok' && !onboardingExplicit) {
      setShowGettingStarted(false);
    }
    photoImports.reset(failures);
    markWalkEdited();
  };

  const restoreWalk = (next: HydrationResult, edit: ExportEdit) => {
    restorePositionRef.current = edit;
    showWalk(next, edit.unstartedJobId, photoImports.takeSuspendedFailures());
    setExportEdit(undefined);
  };

  const showRecentExports = async () => {
    setModal({ kind: 'recent', mode: 'history' });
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
      await noteBuffer.flushAll();
      const next = await storeRef.current!.beginExportEdit(id, position);
      photoImports.suspendFailures();
      setExportEdit({ ...position, previous: { filename: entry.filename, pdf: entry.pdf } });
      showWalk(next);
      resetArtifact();
      setRecentExports([]);
      setModal(null);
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
      noteBuffer.clearAll();
      // A blocked save queue rejects finishExportEdit outright; discard drops
      // the parked edit saves so the interrupted walk stays reachable even
      // when saving keeps failing.
      const next = saveState === 'save-failed'
        ? await storeRef.current!.discardExportEdit()
        : await storeRef.current!.finishExportEdit();
      restoreWalk(next, exportEdit);
      resetArtifact();
      setModal(null);
    } catch {
      setRecentError('Could not return to the interrupted walk. Try again.');
    } finally {
      setRecentBusy(false);
    }
  };

  const handleCloseGettingStarted = () => {
    setShowGettingStarted(false);
    setOnboardingExplicit(false);
  };

  const handleDismissGettingStarted = () => {
    setOnboardingDismissed(true);
    handleCloseGettingStarted();
  };

  const handleToggleHelp = () => {
    if (showGettingStarted) {
      setShowGettingStarted(false);
      setOnboardingExplicit(false);
      return;
    }
    setShowGettingStarted(true);
    setOnboardingExplicit(true);
    scrollWalkTo(0);
  };

  const enterSampleWalk = () => {
    if (exporting || switchingWalk || recentBusy || sampleBusy) return;
    void noteBuffer.flushAll();
    setShowGettingStarted(false);
    setOnboardingExplicit(false);
    setModal(null);
    sampleWalk.enter();
  };

  const exitSampleWalk = () => {
    if (sampleWalk.exit()) {
      setModal(null);
    }
  };

  const resetSampleWalk = () => {
    if (sampleWalk.reset()) {
      setModal(null);
    }
  };

  const runExport = (recovery = false) =>
    walkExport.runExport({
      walk,
      photos,
      jobIdInput,
      exportEdit,
      recovery,
      getPendingNote: noteBuffer.getPendingNote,
      flushPendingNotes: noteBuffer.flushAll,
      onEditFinished: restoreWalk,
      onPostExportSuccess: () => {
        setClearedUndo(null);
        setUndoError(null);
      },
    });

  const requestExport = () => {
    if (inSampleMode) {
      void sampleWalk.runExport();
      return;
    }
    if (exportEdit) {
      void noteBuffer.flushAll();
      setRecentError(null);
      setModal({ kind: 'recent', mode: 'replace' });
      return;
    }
    scrollWalkTo(0);
    void runExport();
  };

  const dismissWalkPrompt = () => {
    draftRequestRef.current += 1;
    setLoadingDrafts(false);
    setModal((cur) => (cur?.kind === 'walk' ? null : cur));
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

  const switchWalk = async (
    options: SwitchWalkOptions,
    { reportDialogError = true } = {},
  ): Promise<boolean> => {
    const store = storeRef.current;
    if (!store || switchingWalk) return false;
    setSwitchingWalk(true);
    setWalkSwitchError(null);
    setUndoError(null);
    try {
      if (options.current === 'discard') {
        noteBuffer.clearAll();
      } else {
        await noteBuffer.flushAll();
      }
      const next = await store.switchWalk(options);
      showWalk(next);
      resetArtifact();
      dismissWalkPrompt();
      scrollWalkTo(0);
      return true;
    } catch {
      if (reportDialogError) {
        setWalkSwitchError('Could not switch walks. Try again or keep editing.');
      }
      return false;
    } finally {
      setSwitchingWalk(false);
    }
  };

  const exportedToRecent = Boolean(postExport?.savedToRecent && !exportEdit);
  const canInstantClear = exportedToRecent && failedImports.length === 0;

  const handleQuickClear = async () => {
    const exportArtifact = walkExport.captureSnapshot();
    if (!walk || walkSwitchLocked || !exportArtifact) return;
    if (!canInstantClear) {
      setModal({ kind: 'walk', prompt: { kind: 'new' } });
      return;
    }
    const snapshot: ClearedWalkSnapshot = {
      walk: { ...walk, jobId: jobIdInput },
      photos: photos.map((p) => ({ ...p })),
      failedImports: [...failedImports],
      exportArtifact,
    };
    const cleared = await switchWalk({ current: 'discard' }, { reportDialogError: false });
    if (cleared) {
      setClearedUndo(snapshot);
    } else {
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
      walkExport.restoreSnapshot(snapshot.exportArtifact);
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
      setModal({ kind: 'walk', prompt: { kind: 'replace' } });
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
    saveState === 'saved' && ((!walk && jobIdInput.trim() !== '') || noteBuffer.hasPending)
      ? 'unsaved'
      : saveState;

  const activePhotos = sampleSession ? sampleSession.photos : photos;
  const exportButtonDisabled = sampleSession
    ? sampleBusy || sampleSession.photos.length === 0 || markingPhotoId !== null
    : readOnly || exportLocked || photos.length === 0 || mutationsLocked || (!!exportEdit && writeBusy);
  const sampleAdditionsDisabled =
    Boolean(sampleSession) &&
    (sampleExport.exporting ||
      markingPhotoId !== null ||
      (sampleSession?.photos.length ?? 0) + sampleWalk.inFlightCount >= MAX_PHOTOS);
  const sampleCaptureDisabledReason =
    sampleSession && sampleSession.photos.length + sampleWalk.inFlightCount >= MAX_PHOTOS
      ? `At the ${MAX_PHOTOS}-photo limit. Remove a photo to free a space.`
      : undefined;
  const exportButtonLabel = inSampleMode
    ? (sampleExport.exporting ? 'Generating PDF…' : 'Export PDF')
    : exporting
      ? 'Generating PDF…'
      : exportEdit
        ? 'Export Edited PDF'
        : isRecoveryExport
          ? 'Recovery export PDF'
          : 'Export PDF';

  return (
    <main className="walk-page mx-auto flex h-dvh max-w-2xl flex-col overflow-hidden border-x bg-surface">
      <div className="shrink-0 border-b border-border bg-surface">
        <header className="flex items-center justify-between gap-1 px-4 pt-[max(.75rem,env(safe-area-inset-top))] pb-2 sm:px-6">
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight">Punch Lens</h1>
            {inSampleMode ? (
              <p className="text-xs text-muted">Sample walk · Not saved</p>
            ) : effectiveSaveState !== 'save-failed' ? (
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
          <nav aria-label="Walk actions" className="walk-toolbar flex shrink-0 items-center gap-1 text-sm">
            <button
              type="button"
              disabled={exportButtonDisabled}
              onClick={requestExport}
            >
              {exportButtonLabel}
            </button>
            <button
              type="button"
              onClick={handleToggleHelp}
              aria-label="Help and getting started"
              aria-expanded={showGettingStarted}
              title="Help and getting started"
              className={`walk-icon-button inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-foreground hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground ${
                showGettingStarted ? 'bg-background ring-1 ring-foreground/40' : ''
              }`}
            >
              <svg
                aria-hidden="true"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="9.5" />
                <path d="M9.5 9.25a2.5 2.5 0 0 1 4.88.8c0 1.65-2.38 2.15-2.38 3.45" />
                <circle cx="12" cy="17" r=".75" fill="currentColor" stroke="none" />
              </svg>
            </button>
            <Actions>
              {inSampleMode ? (
                <>
                  <button
                    type="button"
                    disabled={sampleBusy}
                    onClick={exitSampleWalk}
                  >
                    {hasCurrentWork ? 'Back to my walk' : 'Exit sample'}
                  </button>
                  <button
                    type="button"
                    disabled={sampleBusy || !sampleWalk.canReset}
                    onClick={resetSampleWalk}
                  >
                    Reset sample
                  </button>
                  <ThemeToggle />
                  <p className="border-t border-border px-3 py-2 text-xs text-muted">
                    Sample walks are temporary and stay separate from your saved walks, drafts, and recent exports.
                  </p>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={exportEdit ? cancelEditLocked || mutationsLocked : !hasCurrentWork || walkSwitchLocked}
                    onClick={() => {
                      if (exportEdit) {
                        setRecentError(null);
                        setModal({ kind: 'recent', mode: 'cancel-edit' });
                      } else if (canInstantClear) {
                        void handleQuickClear();
                      } else {
                        setModal({ kind: 'walk', prompt: { kind: 'new' } });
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
                      setModal({ kind: 'walk', prompt: { kind: 'drafts' } });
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
                </>
              )}
            </Actions>
          </nav>
        </header>
        {inSampleMode ? (
          <SampleWalkBar
            canReset={sampleWalk.canReset}
            hasRealWork={hasCurrentWork}
            busy={sampleBusy}
            onReset={resetSampleWalk}
            onExit={exitSampleWalk}
          />
        ) : null}
      </div>

      <div
        ref={scrollContainerRef}
        data-testid="walk-scroll-container"
        className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-4 py-3 sm:px-6"
      >
        <div className="flow-root">
          {showGettingStarted ? (
            <GettingStartedCard
              inSampleMode={inSampleMode}
              sampleDisabled={exporting || switchingWalk || recentBusy || sampleBusy}
              onExploreSample={enterSampleWalk}
              onDismiss={inSampleMode ? handleCloseGettingStarted : handleDismissGettingStarted}
            />
          ) : null}

          {sampleSession ? (
            <>
              <ExportControls
                variant="sample"
                exporting={sampleExport.exporting}
                exportProgress={sampleExport.progress}
                exportError={sampleExport.error}
                exportReady={sampleExport.filename ? { filename: sampleExport.filename } : null}
                exportReadyNote="Sample export. Not added to Recent exports."
                exportWarnings={sampleExport.warnings}
                exportShared={sampleExport.shared}
                exportDownloaded={sampleExport.downloaded}
                savedToRecent={false}
                canQuickClear={false}
                onShare={sampleWalk.shareExport}
                onDownload={sampleWalk.downloadExport}
                onDismissExport={sampleWalk.resetExportArtifact}
                onRetryExport={() => void sampleWalk.runExport()}
              />

              <SampleWalkBanner
                checklist={sampleSession.checklist}
                hasRealWork={hasCurrentWork}
                busy={sampleBusy}
                onExit={exitSampleWalk}
              />

              <JobIdField
                value={sampleSession.walk.jobId}
                onChange={sampleWalk.updateJobId}
                disabled={sampleExport.exporting || markingPhotoId !== null}
              />

              <CapacityIndicator
                committedCount={sampleSession.photos.length}
                inFlightCount={sampleWalk.inFlightCount}
              />

              {sampleWalk.capacityMessage ? (
                <p className="mb-3 border border-foreground px-3 py-2 text-sm" role="alert">
                  {sampleWalk.capacityMessage}
                </p>
              ) : null}

              <FailedImportList
                failures={sampleWalk.failedImports}
                onRetry={(key) => sampleWalk.retryFailedImport(key, markingPhotoId !== null)}
                retryingKey={sampleWalk.retryingImportKey}
              />

              {sampleSession.photos.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border bg-card px-4 py-10 text-center">
                  <p className="font-semibold">All sample photos removed</p>
                  <p className="mt-1 text-sm text-muted">
                    Add a photo below or reset the sample to restore the example photos, markup, and notes.
                  </p>
                  <button
                    type="button"
                    disabled={sampleBusy}
                    onClick={resetSampleWalk}
                    className="mt-4 min-h-11 rounded-md border border-foreground bg-surface px-4 py-2 text-sm font-medium text-foreground hover:bg-background disabled:opacity-50"
                  >
                    Reset sample
                  </button>
                </div>
              ) : (
                <PhotoQueue
                  key={sampleSession.sessionKey}
                  photos={sampleSession.photos}
                  onNoteChange={sampleWalk.updateNote}
                  onRemove={sampleWalk.removePhoto}
                  onMark={handleOpenMarkup}
                  onReorder={sampleWalk.reorderPhotos}
                  disabled={sampleExport.exporting || markingPhotoId !== null}
                  reorderDisabled={sampleBusy || markingPhotoId !== null}
                />
              )}
            </>
          ) : (
            <>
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
                exportProgress={walkExport.exportProgress}
                exportError={walkExport.exportError}
                exportReady={walkExport.exportFilename ? { filename: walkExport.exportFilename } : null}
                exportWarnings={walkExport.exportWarnings}
                exportShared={postExport?.shared}
                exportDownloaded={postExport?.downloaded}
                savedToRecent={isRecoveryExport ? false : postExport ? exportedToRecent : undefined}
                canQuickClear={Boolean(walk && postExport && !isRecoveryExport && !exportEdit && !walkSwitchLocked)}
                clearing={switchingWalk}
                onShare={walkExport.share}
                onDownload={walkExport.download}
                onDismissExport={resetArtifact}
                onRetryExport={() => isRecoveryExport ? void runExport(true) : requestExport()}
                onQuickClear={() => void handleQuickClear()}
              />

              {readOnly ? <ReadOnlyBanner /> : null}

              <JobIdField value={jobIdInput} onChange={handleJobIdChange} disabled={readOnly || mutationsLocked} />

              <CapacityIndicator committedCount={committedCount} inFlightCount={inFlightCount} />

              {photoImports.capacityMessage ? (
                <p className="mb-3 border border-foreground px-3 py-2 text-sm" role="alert">
                  {photoImports.capacityMessage}
                </p>
              ) : null}

              <FailedImportList
                failures={failedImports}
                onRetry={retryFailedImport}
                retryingKey={photoImports.retryingImportKey}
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
                onNoteBlur={noteBuffer.blur}
                onRemove={handleRemove}
                onMark={handleOpenMarkup}
                onReorder={handleReorderPhotos}
                disabled={readOnly || mutationsLocked}
                reorderDisabled={reorderDisabled}
                removingIds={removingIds}
              />
            </>
          )}
        </div>
      </div>

      <CaptureControls
        cameraInputRef={cameraRef}
        libraryInputRef={libraryRef}
        scrollContainerRef={scrollContainerRef}
        onCameraChange={
          inSampleMode
            ? (files) => sampleWalk.selectFiles(files, markingPhotoId !== null)
            : handleFileSelection
        }
        onLibraryChange={
          inSampleMode
            ? (files) => sampleWalk.selectFiles(files, markingPhotoId !== null)
            : handleFileSelection
        }
        disabled={inSampleMode ? sampleAdditionsDisabled : additionsBlocked || mutationsLocked}
        disabledReason={inSampleMode ? sampleCaptureDisabledReason : captureDisabledReason}
        notice={
          inSampleMode ? (
            <p className="text-center text-xs text-muted">
              Sample mode · Photos added here stay temporary
            </p>
          ) : undefined
        }
      />

      {markingPhotoId ? (() => {
        const target = activePhotos.find((p) => p.id === markingPhotoId);
        if (!target) return null;
        return (
          <PhotoMarkupDialog
            photo={target}
            displayNumber={target.order + 1}
            onSave={handleSaveMarks}
            onClose={() => setModal(null)}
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
            if (!exportEdit || writeBusy || walkExport.isInFlight()) return;
            if (downloadPrevious) openExport(exportEdit.previous, true);
            setModal(null);
            scrollWalkTo(0);
            void runExport();
          }}
          onCancelEdit={() => void cancelExportEdit()}
          onClose={() => {
            setRecentExports([]);
            setModal(null);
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
              setModal({ kind: 'walk', prompt: { kind: 'reopen', draft } });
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
