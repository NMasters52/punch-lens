import type { DBSchema } from 'idb';
import type { Walk, WalkPhoto } from '../../types/walk';

export const DB_NAME = 'punch-lens';
export const DB_VERSION = 4;

export type ExportArtifact = { filename: string; pdf: Blob };

export type ExportEdit = {
  previous: ExportArtifact;
  scrollY: number;
  photoId?: string;
  photoOffset?: number;
  unstartedJobId?: string;
};

export type PhotoMetadata = Omit<WalkPhoto, 'blob'>;

/** v4 records omit `blob`; legacy v1–v3 records retain `blob` until migrated. */
export type StoredPhoto = PhotoMetadata & {
  blob?: Blob;
};

export type StoredExportArtifact = {
  filename: string;
  pdfBytes?: ArrayBuffer;
  pdf?: Blob;
};

export type StoredRecentExportPhoto = PhotoMetadata & {
  bytes?: ArrayBuffer;
  blob?: Blob;
};

export type StoredRecentExport = {
  filename: string;
  pdfBytes?: ArrayBuffer;
  pdf?: Blob;
  walk: Walk;
  photos: StoredRecentExportPhoto[];
  exportedAt: number;
};

export type StoredExportEdit = Omit<ExportEdit, 'previous'> & {
  previous: StoredExportArtifact;
  sourceId: string;
  suspendedWalk?: Walk;
};

export interface PunchLensDbSchema extends DBSchema {
  walks: {
    key: string;
    value: Walk;
  };
  recentExports: {
    key: string;
    value: StoredRecentExport;
  };
  exportEdit: {
    key: string;
    value: StoredExportEdit;
  };
  drafts: {
    key: string;
    value: Walk;
  };
  photos: {
    key: string;
    value: StoredPhoto;
    indexes: { byWalkId: string };
  };
  photoBlobs: {
    key: string;
    value: ArrayBuffer;
  };
}
