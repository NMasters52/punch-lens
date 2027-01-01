import type { IDBPDatabase } from 'idb';
import type { PhotoMetadata, PunchLensDbSchema } from './schema';

export type LegacyBlobMigratorHelpers = {
  isReadableBinary: (value: unknown) => value is Blob | ArrayBuffer | ArrayBufferView;
  blobToArrayBuffer: (blob: Blob) => Promise<ArrayBuffer>;
  toStandaloneArrayBuffer: (value: ArrayBuffer | ArrayBufferView) => ArrayBuffer;
  stripPhotoBlob: (photo: PhotoMetadata) => PhotoMetadata;
};

export function createLegacyBlobMigrator(helpers: LegacyBlobMigratorHelpers): {
  ensureMigrated(db: IDBPDatabase<PunchLensDbSchema>): Promise<void>;
  reset(): void;
} {
  let done = false;
  let promise: Promise<void> | null = null;

  return {
    reset() {
      done = false;
      promise = null;
    },

    async ensureMigrated(db: IDBPDatabase<PunchLensDbSchema>): Promise<void> {
      if (done) return;
      if (promise) return promise;

      promise = (async () => {
        const readTx = db.transaction(['photos', 'recentExports', 'exportEdit']);
        const [allPhotos, allExports, currentEdit] = await Promise.all([
          readTx.objectStore('photos').getAll(),
          readTx.objectStore('recentExports').getAll(),
          readTx.objectStore('exportEdit').get('current'),
        ]);
        await readTx.done;

        const legacyPhotos = allPhotos.filter((row) => helpers.isReadableBinary(row.blob));
        const legacyExports = allExports.filter(
          (entry) =>
            helpers.isReadableBinary(entry.pdf) ||
            entry.photos.some((p) => helpers.isReadableBinary(p.blob)),
        );
        const hasLegacyEdit =
          currentEdit !== undefined && helpers.isReadableBinary(currentEdit.previous.pdf);

        if (legacyPhotos.length === 0 && legacyExports.length === 0 && !hasLegacyEdit) {
          done = true;
          return;
        }

        // Convert every legacy Blob to ArrayBuffer outside any IndexedDB transaction
        // so awaiting Blob.arrayBuffer() never auto-commits a transaction. Tolerance
        // is per-record: an already-corrupted legacy WebKit Blob must not brick
        // hydration or the save queue for the rest of the walk.
        const convertedPhotos = (
          await Promise.all(
            legacyPhotos.map(async (row) => {
              try {
                return { id: row.id, bytes: await helpers.blobToArrayBuffer(row.blob!) };
              } catch {
                return null;
              }
            }),
          )
        ).filter((item) => item !== null);

        const convertedExports = (
          await Promise.all(
            legacyExports.map(async (entry) => {
              try {
                const pdfBytes =
                  entry.pdfBytes !== undefined
                    ? helpers.toStandaloneArrayBuffer(entry.pdfBytes)
                    : await helpers.blobToArrayBuffer(entry.pdf!);
                const photos = await Promise.all(
                  entry.photos.map(async (photo) => ({
                    ...helpers.stripPhotoBlob(photo),
                    bytes:
                      photo.bytes !== undefined
                        ? helpers.toStandaloneArrayBuffer(photo.bytes)
                        : await helpers.blobToArrayBuffer(photo.blob!),
                  })),
                );
                return {
                  walkId: entry.walk.id,
                  exportedAt: entry.exportedAt,
                  pdfBytes,
                  photos,
                };
              } catch {
                return null;
              }
            }),
          )
        ).filter((item) => item !== null);

        let convertedEditPdfBytes: ArrayBuffer | undefined;
        if (hasLegacyEdit) {
          try {
            convertedEditPdfBytes =
              currentEdit.previous.pdfBytes !== undefined
                ? helpers.toStandaloneArrayBuffer(currentEdit.previous.pdfBytes)
                : await helpers.blobToArrayBuffer(currentEdit.previous.pdf!);
          } catch {
            convertedEditPdfBytes = undefined;
          }
        }

        if (
          convertedPhotos.length === 0 &&
          convertedExports.length === 0 &&
          convertedEditPdfBytes === undefined
        ) {
          done = true;
          return;
        }

        const writeTx = db.transaction(
          ['photos', 'photoBlobs', 'recentExports', 'exportEdit'],
          'readwrite',
        );
        const photoStore = writeTx.objectStore('photos');
        const photoBlobStore = writeTx.objectStore('photoBlobs');
        const recentExportStore = writeTx.objectStore('recentExports');
        const exportEditStore = writeTx.objectStore('exportEdit');

        try {
          for (const { id, bytes } of convertedPhotos) {
            const current = await photoStore.get(id);
            if (!current) continue;
            const existingBytes = await photoBlobStore.get(id);
            if (existingBytes === undefined) {
              await photoBlobStore.put(bytes, id);
            }
            if ('blob' in current) {
              await photoStore.put(helpers.stripPhotoBlob(current));
            }
          }

          for (const converted of convertedExports) {
            const current = await recentExportStore.get(converted.walkId);
            if (!current || current.exportedAt !== converted.exportedAt) continue;
            if (current.pdf !== undefined || current.photos.some((p) => p.blob !== undefined)) {
              await recentExportStore.put({
                filename: current.filename,
                pdfBytes: converted.pdfBytes,
                walk: current.walk,
                photos: converted.photos,
                exportedAt: current.exportedAt,
              });
            }
          }

          if (convertedEditPdfBytes !== undefined) {
            const current = await exportEditStore.get('current');
            if (current && current.previous.pdf !== undefined) {
              await exportEditStore.put(
                {
                  ...current,
                  previous: {
                    filename: current.previous.filename,
                    pdfBytes: convertedEditPdfBytes,
                  },
                },
                'current',
              );
            }
          }

          await writeTx.done;
          done = true;
        } catch (err) {
          try {
            writeTx.abort();
          } catch {
            /* Already aborted. */
          }
          await writeTx.done.catch(() => undefined);
          throw err;
        }
      })().catch((err) => {
        promise = null;
        throw err;
      });

      return promise;
    },
  };
}
