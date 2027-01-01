import cabinetHingeDataUrl from '../assets/sample/cabinet-hinge.jpg?inline';
import drywallCrackDataUrl from '../assets/sample/drywall-crack.jpg?inline';
import baseboardGapDataUrl from '../assets/sample/baseboard-gap.jpg?inline';
import outletPlateDataUrl from '../assets/sample/outlet-plate.jpg?inline';
import type { PhotoMark, Walk, WalkPhoto } from '../types/walk';
import { cloneMarks } from './marks';

export const SAMPLE_WALK_ID = 'sample-walk';
export const SAMPLE_JOB_ID = 'Sample - Unit 4B Kitchen';

const SAMPLE_WIDTH = 800;
const SAMPLE_HEIGHT = 600;

type SamplePhotoBlueprint = {
  id: string;
  dataUrl: string;
  width: number;
  height: number;
  note: string;
  marks: PhotoMark[];
};

const SAMPLE_PHOTO_BLUEPRINTS: readonly SamplePhotoBlueprint[] = [
  {
    id: 'sample-photo-1',
    dataUrl: cabinetHingeDataUrl,
    width: SAMPLE_WIDTH,
    height: SAMPLE_HEIGHT,
    note: 'Upper right cabinet door hangs low and sits out of alignment. Adjust hinge to square the reveal.',
    marks: [
      {
        id: 'sample-mark-1a',
        kind: 'arrow',
        x1: 0.31,
        y1: 0.56,
        x2: 0.475,
        y2: 0.56,
        color: 'red',
      },
      {
        id: 'sample-mark-1b',
        kind: 'circle',
        cx: 0.5,
        cy: 0.85,
        rx: 0.085,
        ry: 0.075,
        color: 'red',
      },
      {
        id: 'sample-mark-1c',
        kind: 'text',
        x: 0.27,
        y: 0.44,
        text: 'Adjust hinge',
        color: 'yellow',
      },
    ],
  },
  {
    id: 'sample-photo-2',
    dataUrl: drywallCrackDataUrl,
    width: SAMPLE_WIDTH,
    height: SAMPLE_HEIGHT,
    note: 'Hairline crack and scuff along corner bead above backsplash. Skim coat, sand smooth, and touch up paint.',
    marks: [
      {
        id: 'sample-mark-2a',
        kind: 'circle',
        cx: 0.525,
        cy: 0.54,
        rx: 0.09,
        ry: 0.24,
        color: 'red',
      },
      {
        id: 'sample-mark-2b',
        kind: 'arrow',
        x1: 0.74,
        y1: 0.42,
        x2: 0.62,
        y2: 0.48,
        color: 'red',
      },
      {
        id: 'sample-mark-2c',
        kind: 'text',
        x: 0.76,
        y: 0.34,
        text: 'Skim & paint',
        color: 'white',
      },
    ],
  },
  {
    id: 'sample-photo-3',
    dataUrl: baseboardGapDataUrl,
    width: SAMPLE_WIDTH,
    height: SAMPLE_HEIGHT,
    note: 'Open miter gap at baseboard corner near pantry. Caulk full height of seam and touch up finish coat.',
    marks: [
      {
        id: 'sample-mark-3a',
        kind: 'circle',
        cx: 0.497,
        cy: 0.48,
        rx: 0.08,
        ry: 0.2,
        color: 'yellow',
      },
      {
        id: 'sample-mark-3b',
        kind: 'text',
        x: 0.71,
        y: 0.36,
        text: 'Caulk seam',
        color: 'yellow',
      },
    ],
  },
  {
    id: 'sample-photo-4',
    dataUrl: outletPlateDataUrl,
    width: SAMPLE_WIDTH,
    height: SAMPLE_HEIGHT,
    note: 'Duplex outlet cover plate sits crooked and proud on right edge. Shim box flush and level cover plate.',
    marks: [
      {
        id: 'sample-mark-4a',
        kind: 'line',
        x1: 0.35,
        y1: 0.24,
        x2: 0.67,
        y2: 0.24,
        color: 'red',
      },
      {
        id: 'sample-mark-4b',
        kind: 'arrow',
        x1: 0.79,
        y1: 0.52,
        x2: 0.635,
        y2: 0.52,
        color: 'red',
      },
      {
        id: 'sample-mark-4c',
        kind: 'text',
        x: 0.79,
        y: 0.42,
        text: 'Re-level',
        color: 'black',
      },
    ],
  },
];

const blobCache = new Map<string, Blob>();

function decodeJpegDataUrl(dataUrl: string): Blob {
  const cached = blobCache.get(dataUrl);
  if (cached) return cached;
  const marker = ';base64,';
  const index = dataUrl.indexOf(marker);
  if (!dataUrl.startsWith('data:') || index === -1) {
    throw new Error('Invalid bundled sample image data URL');
  }
  const binary = atob(dataUrl.slice(index + marker.length));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'image/jpeg' });
  blobCache.set(dataUrl, blob);
  return blob;
}

export type SampleTaskKey =
  | 'addPhoto'
  | 'editPhoto'
  | 'note'
  | 'movePhoto'
  | 'deletePhoto'
  | 'exportPdf';

export type SampleChecklistState = Record<SampleTaskKey, boolean>;

export const SAMPLE_CHECKLIST_ITEMS: readonly { key: SampleTaskKey; label: string }[] = [
  { key: 'addPhoto', label: 'Add a photo' },
  { key: 'editPhoto', label: 'Edit a photo' },
  { key: 'note', label: 'Add or edit a note' },
  { key: 'movePhoto', label: 'Move a photo' },
  { key: 'deletePhoto', label: 'Delete a photo' },
  { key: 'exportPdf', label: 'Export PDF' },
];

export function createEmptySampleChecklist(): SampleChecklistState {
  return {
    addPhoto: false,
    editPhoto: false,
    note: false,
    movePhoto: false,
    deletePhoto: false,
    exportPdf: false,
  };
}

let nextSampleSessionKey = 1;

export type SampleWalkSession = {
  sessionKey: number;
  walk: Walk;
  photos: WalkPhoto[];
  modified: boolean;
  checklist: SampleChecklistState;
};

/** Create a fresh, purely in-memory sample walk session.
 *  Never stored in IndexedDB and never mixed with user walks, drafts, or exports. */
export function createSampleWalkSession(now = Date.now()): SampleWalkSession {
  const walk: Walk = {
    id: SAMPLE_WALK_ID,
    jobId: SAMPLE_JOB_ID,
    createdAt: now,
    updatedAt: now,
    status: 'active',
  };
  const photos: WalkPhoto[] = SAMPLE_PHOTO_BLUEPRINTS.map((item, index) => ({
    id: item.id,
    walkId: SAMPLE_WALK_ID,
    blob: decodeJpegDataUrl(item.dataUrl),
    mimeType: 'image/jpeg',
    width: item.width,
    height: item.height,
    note: item.note,
    marks: cloneMarks(item.marks),
    createdAt: now + index,
    order: index,
  }));
  return {
    sessionKey: nextSampleSessionKey++,
    walk,
    photos,
    modified: false,
    checklist: createEmptySampleChecklist(),
  };
}
