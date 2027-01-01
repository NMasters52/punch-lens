import { useCallback, useEffect, useRef, useState } from 'react';
import { StorageError, type WalkStore } from '../lib/db';
import type { SaveState } from '../types/walk';

const NOTE_DEBOUNCE_MS = 400;

type PendingNoteEdit = {
  note: string;
  previous: string;
  version: number;
  timer: ReturnType<typeof setTimeout>;
};

export type UseNoteBufferOptions = {
  getStore: () => WalkStore | null;
  getSaveState: () => SaveState;
  onRevertNote: (photoId: string, previousNote: string) => void;
};

export type NoteBuffer = {
  hasPending: boolean;
  edit: (photoId: string, note: string, currentNote: string) => void;
  blur: (photoId: string) => void;
  cancel: (photoId: string) => void;
  flushAll: () => Promise<void>;
  clearAll: () => void;
  getPendingNote: (photoId: string) => string | undefined;
};

export function useNoteBuffer({
  getStore,
  getSaveState,
  onRevertNote,
}: UseNoteBufferOptions): NoteBuffer {
  const pendingNotesRef = useRef(new Map<string, PendingNoteEdit>());
  const noteVersionRef = useRef(new Map<string, number>());
  const [hasPending, setHasPending] = useState(false);

  const clearAll = useCallback(() => {
    for (const entry of pendingNotesRef.current.values()) {
      clearTimeout(entry.timer);
    }
    pendingNotesRef.current.clear();
    noteVersionRef.current.clear();
    setHasPending(false);
  }, []);

  const cancel = useCallback((photoId: string) => {
    const entry = pendingNotesRef.current.get(photoId);
    if (entry) {
      clearTimeout(entry.timer);
      pendingNotesRef.current.delete(photoId);
      setHasPending(pendingNotesRef.current.size > 0);
    }
    noteVersionRef.current.set(photoId, (noteVersionRef.current.get(photoId) ?? 0) + 1);
  }, []);

  const commitNoteToStore = useCallback(
    (photoId: string, note: string, previous: string, version: number): Promise<void> => {
      const store = getStore();
      if (!store) return Promise.resolve();
      return store.updateNote(photoId, note).catch((err) => {
        // Precondition miss (photo removed elsewhere/earlier): revert only if
        // no newer edit superseded this write.
        if (err instanceof StorageError && err.precondition) {
          if (noteVersionRef.current.get(photoId) === version) {
            onRevertNote(photoId, previous);
          }
        }
      });
    },
    [getStore, onRevertNote],
  );

  const flushOne = useCallback(
    (photoId: string): Promise<void> => {
      const entry = pendingNotesRef.current.get(photoId);
      if (!entry) return Promise.resolve();
      clearTimeout(entry.timer);
      pendingNotesRef.current.delete(photoId);
      setHasPending(pendingNotesRef.current.size > 0);
      return commitNoteToStore(photoId, entry.note, entry.previous, entry.version);
    },
    [commitNoteToStore],
  );

  const flushAll = useCallback((): Promise<void> => {
    const entries = Array.from(pendingNotesRef.current.entries());
    if (entries.length === 0) return Promise.resolve();
    for (const [, entry] of entries) {
      clearTimeout(entry.timer);
    }
    pendingNotesRef.current.clear();
    setHasPending(false);
    const writes = entries.map(([photoId, entry]) =>
      commitNoteToStore(photoId, entry.note, entry.previous, entry.version),
    );
    // Queue is latched on a storage failure: enqueue synchronously without
    // awaiting so pause and export settle promptly instead of hanging.
    if (getSaveState() === 'save-failed') {
      return Promise.resolve();
    }
    return Promise.all(writes).then(() => undefined);
  }, [commitNoteToStore, getSaveState]);

  const edit = useCallback(
    (photoId: string, note: string, currentNote: string) => {
      const version = (noteVersionRef.current.get(photoId) ?? 0) + 1;
      noteVersionRef.current.set(photoId, version);
      const existing = pendingNotesRef.current.get(photoId);
      const previous = existing ? existing.previous : currentNote;
      if (existing) clearTimeout(existing.timer);
      const timer = setTimeout(() => {
        void flushOne(photoId);
      }, NOTE_DEBOUNCE_MS);
      pendingNotesRef.current.set(photoId, { note, previous, version, timer });
      setHasPending(true);
    },
    [flushOne],
  );

  const blur = useCallback(
    (photoId: string) => {
      void flushOne(photoId);
    },
    [flushOne],
  );

  const getPendingNote = useCallback((photoId: string): string | undefined => {
    return pendingNotesRef.current.get(photoId)?.note;
  }, []);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushAll();
      }
    };
    const onPageHide = () => {
      void flushAll();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [flushAll]);

  useEffect(() => {
    return () => {
      for (const entry of pendingNotesRef.current.values()) {
        clearTimeout(entry.timer);
      }
      pendingNotesRef.current.clear();
    };
  }, []);

  return {
    hasPending,
    edit,
    blur,
    cancel,
    flushAll,
    clearAll,
    getPendingNote,
  };
}
