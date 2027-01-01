import { useCallback, useRef, useState } from 'react';
import type { FailedImport } from '../components/FailedImportList';
import type { WalkStore } from '../lib/db';
import { DecodeError } from '../lib/images';
import {
  canAcceptSelection,
  remainingPhotoCapacity,
  type Walk,
  type WalkPhoto,
} from '../types/walk';
import type { AppDeps } from './deps';

function fileKey(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

export type UsePhotoImportsOptions = {
  getStore: () => WalkStore | null;
  normalizeImageFile: AppDeps['normalizeImageFile'];
  committedCount: number;
  readOnly: boolean;
  ensureWalk: () => Promise<Walk>;
  onWalkEdited: () => void;
  onPhotoImported: (photo: WalkPhoto) => void;
};

export type PhotoImports = {
  inFlightCount: number;
  capacityMessage: string | null;
  failedImports: FailedImport[];
  retryingImportKey: string | null;
  selectFiles: (fileList: FileList | null, blocked: boolean) => void;
  retry: (key: string, blocked: boolean) => void;
  reconcileRecovered: (committedPhotos: readonly WalkPhoto[]) => void;
  suspendFailures: () => void;
  takeSuspendedFailures: () => FailedImport[];
  reset: (nextFailures?: FailedImport[]) => void;
};

export function usePhotoImports({
  getStore,
  normalizeImageFile,
  committedCount,
  readOnly,
  ensureWalk,
  onWalkEdited,
  onPhotoImported,
}: UsePhotoImportsOptions): PhotoImports {
  const importChainRef = useRef<Promise<void>>(Promise.resolve());
  const importPhotoIdsRef = useRef(new Map<string, string>());
  const suspendedFailuresRef = useRef<FailedImport[]>([]);
  const [inFlightCount, setInFlightCount] = useState(0);
  const [capacityMessage, setCapacityMessage] = useState<string | null>(null);
  const [failedImports, setFailedImports] = useState<FailedImport[]>([]);
  const [retryingImportKey, setRetryingImportKey] = useState<string | null>(null);

  const processFilesInOrder = useCallback(
    (files: File[]): Promise<void> => {
      const s = getStore();
      if (!s || readOnly) return Promise.resolve();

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
      onWalkEdited();

      setInFlightCount((n) => n + selectionCount);
      importChainRef.current = importChainRef.current.then(async () => {
        try {
          await ensureWalk();
          const store = getStore()!;
          for (let i = 0; i < files.length; i += 1) {
            const file = files[i]!;
            const key = fileKey(file);
            try {
              const order = await store.countPhotos();
              const normalized = await normalizeImageFile(file);
              const id = globalThis.crypto?.randomUUID?.() ?? `photo-${Date.now()}-${order}`;
              importPhotoIdsRef.current.set(key, id);
              const saved = await store.appendPhoto({
                id,
                blob: normalized.blob,
                mimeType: normalized.mimeType,
                width: normalized.width,
                height: normalized.height,
                note: '',
                createdAt: Date.now(),
                order,
              });
              importPhotoIdsRef.current.delete(key);
              onPhotoImported(saved);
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
    [
      getStore,
      readOnly,
      committedCount,
      inFlightCount,
      ensureWalk,
      normalizeImageFile,
      onPhotoImported,
      onWalkEdited,
    ],
  );

  const selectFiles = useCallback(
    (fileList: FileList | null, blocked: boolean) => {
      if (blocked || !fileList || fileList.length === 0) return;
      void processFilesInOrder(Array.from(fileList));
    },
    [processFilesInOrder],
  );

  const retry = useCallback(
    (key: string, blocked: boolean) => {
      const item = failedImports.find((f) => f.key === key);
      if (!item || readOnly || blocked) return;
      setRetryingImportKey(key);
      void processFilesInOrder([item.file]).finally(() => setRetryingImportKey(null));
    },
    [failedImports, readOnly, processFilesInOrder],
  );

  const reconcileRecovered = useCallback((committedPhotos: readonly WalkPhoto[]) => {
    // Match storage retries to their original file, preserving unrelated
    // decode failures without offering to import recovered photos twice.
    const committedIds = new Set(committedPhotos.map((photo) => photo.id));
    const recoveredKeys = new Set<string>();
    for (const [key, id] of importPhotoIdsRef.current) {
      if (committedIds.has(id)) {
        recoveredKeys.add(key);
        importPhotoIdsRef.current.delete(key);
      }
    }
    setFailedImports((current) => current.filter((item) => !recoveredKeys.has(item.key)));
  }, []);

  const suspendFailures = useCallback(() => {
    suspendedFailuresRef.current = failedImports;
  }, [failedImports]);

  const takeSuspendedFailures = useCallback((): FailedImport[] => {
    const stashed = suspendedFailuresRef.current;
    suspendedFailuresRef.current = [];
    return stashed;
  }, []);

  const reset = useCallback((nextFailures: FailedImport[] = []) => {
    importPhotoIdsRef.current.clear();
    setFailedImports(nextFailures);
    setCapacityMessage(null);
  }, []);

  return {
    inFlightCount,
    capacityMessage,
    failedImports,
    retryingImportKey,
    selectFiles,
    retry,
    reconcileRecovered,
    suspendFailures,
    takeSuspendedFailures,
    reset,
  };
}
