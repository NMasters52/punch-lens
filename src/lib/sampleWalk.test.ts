// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createSampleWalkSession, SAMPLE_JOB_ID } from './sampleWalk';
import { renderPdfBytes } from './pdf/layout';
import { loadFontBytes } from './pdf/test-assets';
import { MAX_NOTE_CHARS } from '../types/walk';

describe('sampleWalk', () => {
  it('builds 4 valid JPEG photos with annotations and notes within limits', async () => {
    const session = createSampleWalkSession(1_700_000_000_000);
    expect(session.walk.jobId).toBe(SAMPLE_JOB_ID);
    expect(session.modified).toBe(false);
    expect(session.photos).toHaveLength(4);

    const markKinds = new Set<string>();
    for (let i = 0; i < session.photos.length; i += 1) {
      const photo = session.photos[i]!;
      expect(photo.order).toBe(i);
      expect(photo.mimeType).toBe('image/jpeg');
      expect(photo.note.length).toBeGreaterThan(0);
      expect(photo.note.length).toBeLessThanOrEqual(MAX_NOTE_CHARS);
      expect(photo.marks?.length).toBeGreaterThan(0);
      for (const mark of photo.marks ?? []) {
        markKinds.add(mark.kind);
      }
      const bytes = new Uint8Array(await photo.blob.arrayBuffer());
      expect(bytes[0]).toBe(0xff);
      expect(bytes[1]).toBe(0xd8);
    }

    expect(markKinds).toEqual(new Set(['arrow', 'circle', 'line', 'text']));
  });

  it('renders a valid single-page 2x2 PDF with zero glyph warnings', async () => {
    const session = createSampleWalkSession(new Date(2026, 11, 30, 12, 0, 0).getTime());
    const fontBytes = loadFontBytes();

    const result = await renderPdfBytes({
      type: 'render',
      jobId: session.walk.jobId,
      walkCreatedAt: session.walk.createdAt,
      fontBytes,
      photos: await Promise.all(
        session.photos.map(async (photo) => ({
          order: photo.order + 1,
          jpegBytes: await photo.blob.arrayBuffer(),
          width: photo.width,
          height: photo.height,
          note: photo.note,
          marks: photo.marks,
        })),
      ),
    });

    expect(result.warnings).toBeUndefined();
    expect(result.filename).toBe('Sample-Unit-4B-Kitchen.pdf');

    const doc = await getDocument({ data: result.bytes, useSystemFonts: true, verbosity: 0 }).promise;
    expect(doc.numPages).toBe(1);
    const page = await doc.getPage(1);
    const content = await page.getTextContent();
    const text = content.items.map((item) => ('str' in item ? item.str : '')).join(' ');

    expect(text).toContain('Sample-Unit-4B-Kitchen');
    expect(text).toContain('Adjust hinge');
    expect(text).toContain('Skim & paint');
    expect(text).toContain('Caulk seam');
    expect(text).toContain('Re-level');
    expect(text).toContain('Upper right cabinet door');
    expect(text).toContain('Duplex outlet cover plate');
  });
});
