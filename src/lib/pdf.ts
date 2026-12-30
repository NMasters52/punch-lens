// Main-thread PDF export wrapper (spawns the Web Worker).
// OWNED BY: images/PDF agent. Keep exported signatures identical.

import type { PdfPhotoInput, PdfRenderRequest, PdfWorkerOutgoing } from '../types/walk';
import { buildPdfFilename } from './pdf/layout';

import fontDataUrl from '../assets/fonts/DejaVuSans.ttf?inline';
import PdfWorker from '../workers/pdf.worker.ts?worker&inline';

export class PdfExportError extends Error {
  constructor(
    public code: 'render' | 'font' | 'worker',
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'PdfExportError';
  }
}

export type ExportSnapshot = {
  jobId: string;
  walkCreatedAt: number;
  photos: PdfPhotoInput[];
};

export type ExportProgress = (info: { photosDone: number; totalPhotos: number }) => void;

let fontBytesCache: ArrayBuffer | null = null;

function decodeBase64DataUrl(dataUrl: string): ArrayBuffer {
  const marker = ';base64,';
  const index = dataUrl.indexOf(marker);
  if (!dataUrl.startsWith('data:') || index === -1) {
    throw new PdfExportError('font', 'Failed to decode bundled font');
  }
  const binary = atob(dataUrl.slice(index + marker.length));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function loadFontBytes(): ArrayBuffer {
  if (!fontBytesCache) {
    try {
      fontBytesCache = decodeBase64DataUrl(fontDataUrl);
    } catch (cause) {
      if (cause instanceof PdfExportError) throw cause;
      throw new PdfExportError('font', 'Failed to load bundled font', { cause });
    }
  }
  return fontBytesCache;
}

let exportInFlight: Promise<{ bytes: Uint8Array; filename: string; warnings?: string[] }> | null = null;

export async function renderWalkPdf(
  snapshot: ExportSnapshot,
  onProgress?: ExportProgress,
): Promise<{ bytes: Uint8Array; filename: string; warnings?: string[] }> {
  if (exportInFlight) {
    throw new PdfExportError('worker', 'PDF export already in progress');
  }

  if (snapshot.photos.length === 0) {
    throw new PdfExportError('render', 'Cannot export an empty walk');
  }

  const run = (async () => {
    const fontBytes = loadFontBytes();

    const request: PdfRenderRequest = {
      type: 'render',
      jobId: snapshot.jobId,
      walkCreatedAt: snapshot.walkCreatedAt,
      photos: snapshot.photos,
      fontBytes,
    };

    // Inline worker code stays in the loaded app, independent of HTTP cache.
    const worker = new PdfWorker();

    try {
      return await new Promise<{ bytes: Uint8Array; filename: string; warnings?: string[] }>((resolve, reject) => {
        const onMessage = (event: MessageEvent<PdfWorkerOutgoing>) => {
          const msg = event.data;
          if (msg.type === 'progress') {
            onProgress?.({ photosDone: msg.photosDone, totalPhotos: msg.totalPhotos });
            return;
          }
          worker.removeEventListener('message', onMessage);
          worker.terminate();
          if (msg.type === 'done') {
            resolve({ bytes: new Uint8Array(msg.bytes), filename: msg.filename, warnings: msg.warnings });
          } else {
            reject(new PdfExportError(msg.code, msg.message));
          }
        };

        worker.addEventListener('message', onMessage);
        worker.addEventListener('error', (err) => {
          worker.removeEventListener('message', onMessage);
          worker.terminate();
          reject(new PdfExportError('render', err.message || 'Worker error', { cause: err }));
        });

        worker.postMessage(request);
      });
    } catch (e) {
      worker.terminate();
      if (e instanceof PdfExportError) throw e;
      throw new PdfExportError('render', 'PDF render failed', { cause: e });
    }
  })();

  exportInFlight = run;
  try {
    return await run;
  } finally {
    exportInFlight = null;
  }
}

export { buildPdfFilename };
