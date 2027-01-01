import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createFakeWalkStore, resetFakeWalkStoreIds } from './fakeWalkStore';
import { buildTestDeps, jpegFile, renderApp, PdfExportError } from './testUtils';
import { SAMPLE_JOB_ID } from '../lib/sampleWalk';

beforeEach(() => {
  localStorage.clear();
  resetFakeWalkStoreIds();
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

async function waitForReady() {
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: /punch lens/i })).toBeInTheDocument(),
  );
  await waitFor(() =>
    expect(screen.queryByText(/loading walk/i)).not.toBeInTheDocument(),
  );
}

describe('first-time user experience and onboarding', () => {
  it('shows a non-blocking Getting Started card for new users and persists dismissal locally', async () => {
    const firstStore = createFakeWalkStore();
    const first = renderApp(buildTestDeps(firstStore));
    await waitForReady();

    // Card is visible and explains core steps without blocking workspace controls.
    expect(screen.getByRole('heading', { name: /let's get started/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /explore sample walk/i })).toBeEnabled();
    expect(screen.getByLabelText(/job \/ lot id/i)).toBeEnabled();
    expect(screen.getByLabelText(/take photo/i)).toBeEnabled();
    expect(screen.getByLabelText(/add photos/i)).toBeEnabled();

    // Dismissing hides the card and persists locally.
    await first.user.click(screen.getByRole('button', { name: /^dismiss$/i }));
    expect(screen.queryByRole('heading', { name: /let's get started/i })).not.toBeInTheDocument();
    first.unmount();

    // Reloading with an empty walk keeps the card dismissed.
    const secondStore = createFakeWalkStore();
    const second = renderApp(buildTestDeps(secondStore));
    await waitForReady();
    expect(screen.queryByRole('heading', { name: /let's get started/i })).not.toBeInTheDocument();

    // Reopening via the help icon brings the card back and toggles cleanly.
    const helpBtn = screen.getByRole('button', { name: /help and getting started/i });
    expect(helpBtn).toHaveAttribute('aria-expanded', 'false');
    await second.user.click(helpBtn);
    expect(helpBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('heading', { name: /let's get started/i })).toBeInTheDocument();

    await second.user.click(helpBtn);
    expect(helpBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('heading', { name: /let's get started/i })).not.toBeInTheDocument();
    second.unmount();

    // Clearing browser data does not introduce any blocking step: normal controls remain immediately usable.
    localStorage.clear();
    const thirdStore = createFakeWalkStore();
    const third = renderApp(buildTestDeps(thirdStore));
    await waitForReady();
    expect(screen.getByRole('heading', { name: /let's get started/i })).toBeInTheDocument();
    await third.user.upload(screen.getByLabelText(/add photos/i), jpegFile('direct.jpg'));
    await screen.findByText('1 of 50 photos');
    // Starting real work automatically moves the un-dismissed card out of the way.
    expect(screen.queryByRole('heading', { name: /let's get started/i })).not.toBeInTheDocument();
  });

  it('lets returning users with an active walk, draft, or recent export resume immediately', async () => {
    // 1. Existing active walk (even with empty localStorage): skips history queries and never hydrates recent exports
    const activeStore = createFakeWalkStore({
      initialHydration: {
        status: 'ok',
        walk: { id: 'w1', jobId: 'Lot 12', createdAt: 1, updatedAt: 1, status: 'active' },
        photos: [
          {
            id: 'p1',
            walkId: 'w1',
            blob: new Blob(['x'], { type: 'image/jpeg' }),
            mimeType: 'image/jpeg',
            width: 32,
            height: 32,
            note: 'Existing note',
            createdAt: 1,
            order: 0,
          },
        ],
      },
    });
    const activeListRecentSpy = vi.spyOn(activeStore, 'listRecentExports');
    const activeHasHistorySpy = vi.spyOn(activeStore, 'hasWalkHistory');
    const first = renderApp(buildTestDeps(activeStore));
    await waitForReady();
    expect(screen.queryByRole('heading', { name: /let's get started/i })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/job \/ lot id/i)).toHaveValue('Lot 12');
    expect(activeListRecentSpy).not.toHaveBeenCalled();
    expect(activeHasHistorySpy).not.toHaveBeenCalled();
    first.unmount();

    // 2. Empty active walk, but user has a recent export: uses lightweight hasWalkHistory, never listRecentExports
    const recentStore = createFakeWalkStore();
    await recentStore.saveRecentExport({
      filename: 'Lot-99.pdf',
      pdf: new Blob(['%PDF'], { type: 'application/pdf' }),
      walk: { id: 'w-old', jobId: 'Lot 99', createdAt: 1, updatedAt: 1, status: 'active' },
      photos: [],
    });
    const recentListSpy = vi.spyOn(recentStore, 'listRecentExports');
    const recentHasHistorySpy = vi.spyOn(recentStore, 'hasWalkHistory');
    const second = renderApp(buildTestDeps(recentStore));
    await waitForReady();
    expect(screen.queryByRole('heading', { name: /let's get started/i })).not.toBeInTheDocument();
    expect(recentHasHistorySpy).toHaveBeenCalledTimes(1);
    expect(recentListSpy).not.toHaveBeenCalled();
    second.unmount();

    // 3. Empty active walk, but user has a parked draft
    const draftStore = createFakeWalkStore();
    await draftStore.createWalk('Draft Lot');
    await draftStore.switchWalk({ current: 'park' });
    const draftListSpy = vi.spyOn(draftStore, 'listDrafts');
    const third = renderApp(buildTestDeps(draftStore));
    await waitForReady();
    expect(screen.queryByRole('heading', { name: /let's get started/i })).not.toBeInTheDocument();
    expect(draftListSpy).not.toHaveBeenCalled();
    third.unmount();

    // 4. Dismissed preference in localStorage skips hasWalkHistory completely
    localStorage.setItem('punch-lens.onboarding-dismissed', '1');
    const dismissedStore = createFakeWalkStore();
    const dismissedHistorySpy = vi.spyOn(dismissedStore, 'hasWalkHistory');
    const fourth = renderApp(buildTestDeps(dismissedStore));
    await waitForReady();
    expect(screen.queryByRole('heading', { name: /let's get started/i })).not.toBeInTheDocument();
    expect(dismissedHistorySpy).not.toHaveBeenCalled();
    fourth.unmount();
  });

  it('provides a fully interactive sample walk that stays completely separate from user reports', async () => {
    const store = createFakeWalkStore({
      initialHydration: {
        status: 'ok',
        walk: { id: 'real-walk', jobId: 'Real Lot 7', createdAt: 100, updatedAt: 100, status: 'active' },
        photos: [
          {
            id: 'real-photo-1',
            walkId: 'real-walk',
            blob: new Blob(['real'], { type: 'image/jpeg' }),
            mimeType: 'image/jpeg',
            width: 32,
            height: 32,
            note: 'Do not overwrite me',
            createdAt: 100,
            order: 0,
          },
        ],
      },
    });

    const createWalkSpy = vi.spyOn(store, 'createWalk');
    const appendPhotoSpy = vi.spyOn(store, 'appendPhoto');
    const removePhotoSpy = vi.spyOn(store, 'removePhoto');
    const reorderPhotosSpy = vi.spyOn(store, 'reorderPhotos');
    const updateNoteSpy = vi.spyOn(store, 'updateNote');
    const updateMarksSpy = vi.spyOn(store, 'updateMarks');
    const updateJobIdSpy = vi.spyOn(store, 'updateJobId');
    const saveRecentExportSpy = vi.spyOn(store, 'saveRecentExport');
    const switchWalkSpy = vi.spyOn(store, 'switchWalk');
    const clearWalkSpy = vi.spyOn(store, 'clearWalk');

    const renderPdfSpy = vi.fn(async (snapshot) => ({
      bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
      filename: `${snapshot.jobId.replace(/\s+/g, '-')}.pdf`,
    }));

    const { user } = renderApp(buildTestDeps(store, { renderPdf: renderPdfSpy }));
    await waitForReady();

    // Open onboarding via the help icon while on a real walk.
    await user.click(screen.getByRole('button', { name: /help and getting started/i }));
    await user.click(screen.getByRole('button', { name: /explore sample walk/i }));

    // Sample walk loads with 4 annotated photos, notes, and an interactive 6-item checklist.
    const sampleBanner = screen.getByLabelText(/sample walk mode/i);
    expect(sampleBanner).toBeInTheDocument();
    expect(screen.getByText('4 of 50 photos')).toBeInTheDocument();
    expect(screen.getByLabelText(/job \/ lot id/i)).toHaveValue(SAMPLE_JOB_ID);
    expect(screen.getAllByRole('button', { name: /^edit photo \(3\)$/i })).toHaveLength(3);
    expect(screen.getByRole('button', { name: /^edit photo \(2\)$/i })).toBeInTheDocument();

    const checklist = within(sampleBanner).getByRole('list', { name: /sample walk checklist/i });
    const taskItem = (task: string) => checklist.querySelector(`[data-task="${task}"]`)!;
    expect(within(sampleBanner).getByText('0 of 6 done')).toBeInTheDocument();
    expect(taskItem('addPhoto')).toHaveAttribute('data-done', 'false');

    // 1. Add a photo in sample mode (stays purely in memory).
    await user.upload(screen.getByLabelText(/add photos/i), jpegFile('sample-extra.jpg'));
    await screen.findByText('5 of 50 photos');
    expect(taskItem('addPhoto')).toHaveAttribute('data-done', 'true');
    expect(within(sampleBanner).getByText('1 of 6 done')).toBeInTheDocument();

    // Edit job ID in sample mode.
    const jobIdField = screen.getByLabelText(/job \/ lot id/i);
    await user.clear(jobIdField);
    await user.type(jobIdField, 'Sample Custom Title');
    expect(jobIdField).toHaveValue('Sample Custom Title');

    // 2. Edit a sample photo note.
    const firstNote = screen.getAllByLabelText(/note \(optional\)/i)[0]!;
    await user.clear(firstNote);
    await user.type(firstNote, 'Updated sample note');
    expect(firstNote).toHaveValue('Updated sample note');
    expect(taskItem('note')).toHaveAttribute('data-done', 'true');
    expect(within(sampleBanner).getByText('2 of 6 done')).toBeInTheDocument();

    // 3. Open and save markup on sample photo 1 (clear existing marks via Clear + Done).
    await user.click(screen.getAllByRole('button', { name: /^edit photo/i })[0]!);
    const markupDialog = await screen.findByRole('dialog', { name: /edit photo 1/i });
    await user.click(within(markupDialog).getByRole('button', { name: /^clear$/i }));
    await user.click(within(markupDialog).getByRole('button', { name: /^done$/i }));
    expect(screen.getAllByRole('button', { name: /^edit photo/i })[0]).toHaveTextContent(/^Edit photo$/);
    expect(taskItem('editPhoto')).toHaveAttribute('data-done', 'true');
    expect(within(sampleBanner).getByText('3 of 6 done')).toBeInTheDocument();

    // 4. Reorder photo 2 to top in sample mode.
    const moveButtons = screen.getAllByRole('button', { name: /^move$/i });
    await user.click(moveButtons[1]!);
    await user.click(screen.getByRole('button', { name: /^move to top$/i }));
    // After moving photo 2 to top, the updated note from old photo 1 is now on Photo 2.
    expect(screen.getAllByLabelText(/note \(optional\)/i)[1]).toHaveValue('Updated sample note');
    expect(taskItem('movePhoto')).toHaveAttribute('data-done', 'true');
    expect(within(sampleBanner).getByText('4 of 6 done')).toBeInTheDocument();

    // 5. Remove a sample photo.
    await user.click(
      screen.getAllByRole('button', { hidden: true, name: /remove photo/i })[0]!,
    );
    expect(screen.getByText('4 of 50 photos')).toBeInTheDocument();
    expect(taskItem('deletePhoto')).toHaveAttribute('data-done', 'true');
    expect(within(sampleBanner).getByText('5 of 6 done')).toBeInTheDocument();

    // 6. Export sample PDF.
    await user.click(screen.getByRole('button', { name: /^export pdf$/i }));
    await waitFor(() => expect(renderPdfSpy).toHaveBeenCalledTimes(1));
    expect(renderPdfSpy.mock.calls[0]![0]).toMatchObject({
      jobId: 'Sample Custom Title',
    });
    expect(renderPdfSpy.mock.calls[0]![0].photos).toHaveLength(4);
    expect(await screen.findByText(/sample export\. not added to recent exports\./i)).toBeInTheDocument();
    expect(taskItem('exportPdf')).toHaveAttribute('data-done', 'true');
    expect(within(sampleBanner).getByText(/6 of 6 done/i)).toBeInTheDocument();
    expect(within(sampleBanner).getByText(/tried every feature/i)).toBeInTheDocument();

    // Reset sample restores all 4 original photos, marks, notes, job ID, and resets checklist.
    const sampleBar = screen.getByRole('region', { name: /sample walk bar/i });
    await user.click(within(sampleBar).getByRole('button', { name: /^reset sample$/i }));
    expect(screen.getByText('4 of 50 photos')).toBeInTheDocument();
    expect(screen.getByLabelText(/job \/ lot id/i)).toHaveValue(SAMPLE_JOB_ID);
    expect(screen.getAllByRole('button', { name: /^edit photo/i })[0]).toHaveTextContent('Edit photo (3)');
    expect(within(sampleBanner).getByText('0 of 6 done')).toBeInTheDocument();
    expect(taskItem('addPhoto')).toHaveAttribute('data-done', 'false');
    expect(taskItem('exportPdf')).toHaveAttribute('data-done', 'false');

    // Exit sample back to the real walk via the always-visible sticky sample bar.
    await user.click(within(sampleBar).getByRole('button', { name: /back to my walk/i }));
    expect(screen.queryByLabelText(/sample walk mode/i)).not.toBeInTheDocument();
    expect(screen.getByText('1 of 50 photos')).toBeInTheDocument();
    expect(screen.getByLabelText(/job \/ lot id/i)).toHaveValue('Real Lot 7');
    expect(screen.getByLabelText(/note \(optional\)/i)).toHaveValue('Do not overwrite me');

    // Confirm ZERO store mutations occurred during the entire sample session.
    expect(createWalkSpy).not.toHaveBeenCalled();
    expect(appendPhotoSpy).not.toHaveBeenCalled();
    expect(removePhotoSpy).not.toHaveBeenCalled();
    expect(reorderPhotosSpy).not.toHaveBeenCalled();
    expect(updateNoteSpy).not.toHaveBeenCalled();
    expect(updateMarksSpy).not.toHaveBeenCalled();
    expect(updateJobIdSpy).not.toHaveBeenCalled();
    expect(saveRecentExportSpy).not.toHaveBeenCalled();
    expect(switchWalkSpy).not.toHaveBeenCalled();
    expect(clearWalkSpy).not.toHaveBeenCalled();
    expect(await store.listRecentExports()).toEqual([]);
    expect(await store.listDrafts()).toEqual([]);
    expect((await store.hydrate())).toMatchObject({
      status: 'ok',
      walk: { id: 'real-walk', jobId: 'Real Lot 7' },
    });
  });

  it('offers a Reset sample action when all sample photos are removed and allows opening guide in sample mode', async () => {
    const store = createFakeWalkStore();
    const { user } = renderApp(buildTestDeps(store));
    await waitForReady();

    await user.click(screen.getByRole('button', { name: /explore sample walk/i }));
    expect(screen.getByText('4 of 50 photos')).toBeInTheDocument();

    // Opening help inside sample mode shows the workflow guide with "Close guide".
    await user.click(screen.getByRole('button', { name: /help and getting started/i }));
    expect(screen.getByRole('heading', { name: /let's get started/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /explore sample walk/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^close guide$/i }));
    expect(screen.queryByRole('heading', { name: /let's get started/i })).not.toBeInTheDocument();
    // Closing the guide inside sample mode must not persist permanent onboarding dismissal (RC-1).
    expect(localStorage.getItem('punch-lens.onboarding-dismissed')).toBeNull();

    // Remove all 4 sample photos.
    for (let i = 0; i < 4; i += 1) {
      const removeButtons = screen.getAllByRole('button', { hidden: true, name: /remove photo/i });
      fireEvent.click(removeButtons[0]!);
    }

    expect(screen.getByText(/all sample photos removed/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^export pdf$/i })).toBeDisabled();

    // Restore from empty state button.
    const emptySectionReset = screen.getAllByRole('button', { name: /^reset sample$/i }).at(-1)!;
    await user.click(emptySectionReset);
    expect(screen.getByText('4 of 50 photos')).toBeInTheDocument();
  });

  it('re-shows Getting Started on reload after closing the guide inside sample mode (RC-1)', async () => {
    const first = renderApp(buildTestDeps(createFakeWalkStore()));
    await waitForReady();
    await first.user.click(screen.getByRole('button', { name: /explore sample walk/i }));
    await first.user.click(screen.getByRole('button', { name: /help and getting started/i }));
    await first.user.click(screen.getByRole('button', { name: /^close guide$/i }));
    expect(localStorage.getItem('punch-lens.onboarding-dismissed')).toBeNull();
    first.unmount();

    const reloaded = renderApp(buildTestDeps(createFakeWalkStore()));
    await waitForReady();
    expect(screen.getByRole('heading', { name: /let's get started/i })).toBeInTheDocument();
    reloaded.unmount();
  });

  it('does not mark Edit a photo done or modified on a no-op Done in sample mode (IR-1)', async () => {
    const store = createFakeWalkStore();
    const { user } = renderApp(buildTestDeps(store));
    await waitForReady();

    await user.click(screen.getByRole('button', { name: /explore sample walk/i }));
    const sampleBar = screen.getByRole('region', { name: /sample walk bar/i });
    const sampleBanner = screen.getByLabelText(/sample walk mode/i);
    const checklist = within(sampleBanner).getByRole('list', { name: /sample walk checklist/i });
    const editTask = () => checklist.querySelector('[data-task="editPhoto"]')!;
    const resetBtn = () => within(sampleBar).getByRole('button', { name: /^reset sample$/i });

    expect(editTask()).toHaveAttribute('data-done', 'false');
    expect(resetBtn()).toBeDisabled();

    // Opening and cancelling does not mark done.
    await user.click(screen.getAllByRole('button', { name: /^edit photo/i })[0]!);
    let dialog = await screen.findByRole('dialog', { name: /edit photo 1/i });
    await user.click(within(dialog).getByRole('button', { name: /^cancel$/i }));
    expect(editTask()).toHaveAttribute('data-done', 'false');
    expect(within(sampleBanner).getByText('0 of 6 done')).toBeInTheDocument();
    expect(resetBtn()).toBeDisabled();

    // Opening and tapping Done without changing marks does not mark done or modified.
    await user.click(screen.getAllByRole('button', { name: /^edit photo/i })[0]!);
    dialog = await screen.findByRole('dialog', { name: /edit photo 1/i });
    await user.click(within(dialog).getByRole('button', { name: /^done$/i }));
    expect(editTask()).toHaveAttribute('data-done', 'false');
    expect(within(sampleBanner).getByText('0 of 6 done')).toBeInTheDocument();
    expect(resetBtn()).toBeDisabled();
    expect(screen.getAllByRole('button', { name: /^edit photo/i })[0]).toHaveTextContent('Edit photo (3)');

    // Making an actual markup change and tapping Done marks Edit a photo done.
    await user.click(screen.getAllByRole('button', { name: /^edit photo/i })[0]!);
    dialog = await screen.findByRole('dialog', { name: /edit photo 1/i });
    await user.click(within(dialog).getByRole('button', { name: /^clear$/i }));
    await user.click(within(dialog).getByRole('button', { name: /^done$/i }));
    expect(editTask()).toHaveAttribute('data-done', 'true');
    expect(within(sampleBanner).getByText('1 of 6 done')).toBeInTheDocument();
    expect(resetBtn()).toBeEnabled();
  });

  it('handles sample export failure, retry, and revokes download blob URLs on exit', async () => {
    const store = createFakeWalkStore();
    let attempts = 0;
    const renderPdfSpy = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new PdfExportError('render', 'Sample render failed');
      }
      return {
        bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
        filename: 'Sample-Unit-4B-Kitchen.pdf',
      };
    });

    const createObjectUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:sample-pdf-url');
    const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    const { user } = renderApp(buildTestDeps(store, { renderPdf: renderPdfSpy }));
    await waitForReady();

    await user.click(screen.getByRole('button', { name: /explore sample walk/i }));
    const sampleBanner = screen.getByLabelText(/sample walk mode/i);
    const checklist = within(sampleBanner).getByRole('list', { name: /sample walk checklist/i });
    const exportTask = () => checklist.querySelector('[data-task="exportPdf"]')!;

    // First export fails: shows alert + retry, checklist stays incomplete.
    await user.click(screen.getByRole('button', { name: /^export pdf$/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/sample render failed/i);
    expect(exportTask()).toHaveAttribute('data-done', 'false');

    // Retry succeeds and marks Export PDF done.
    await user.click(screen.getByRole('button', { name: /^retry export$/i }));
    expect(await screen.findByText(/sample pdf ready/i)).toBeInTheDocument();
    expect(exportTask()).toHaveAttribute('data-done', 'true');

    // Download creates a blob URL; exiting sample mode revokes it.
    await user.click(screen.getByRole('button', { name: /^download$/i }));
    expect(createObjectUrlSpy).toHaveBeenCalled();

    const sampleBar = screen.getByRole('region', { name: /sample walk bar/i });
    await user.click(within(sampleBar).getByRole('button', { name: /^exit sample$/i }));
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:sample-pdf-url');
    expect(await store.listRecentExports()).toEqual([]);
  });

  it('flushes pending debounced real-walk notes on sample entry and works safely under save-failed', async () => {
    // 1. Pending debounced note flushes before entering sample mode.
    const flushStore = createFakeWalkStore({
      initialHydration: {
        status: 'ok',
        walk: { id: 'w-flush', jobId: 'Lot Flush', createdAt: 1, updatedAt: 1, status: 'active' },
        photos: [
          {
            id: 'p-flush',
            walkId: 'w-flush',
            blob: new Blob(['a'], { type: 'image/jpeg' }),
            mimeType: 'image/jpeg',
            width: 32,
            height: 32,
            note: '',
            createdAt: 1,
            order: 0,
          },
        ],
      },
    });
    const updateNoteSpy = vi.spyOn(flushStore, 'updateNote');
    const first = renderApp(buildTestDeps(flushStore));
    await waitForReady();

    await first.user.click(screen.getByRole('button', { name: /^add note$/i }));
    await first.user.type(screen.getByLabelText(/note \(optional\)/i), 'Pending real note');
    // Immediately open help -> Explore sample walk before the 400ms debounce fires.
    await first.user.click(screen.getByRole('button', { name: /help and getting started/i }));
    await first.user.click(screen.getByRole('button', { name: /explore sample walk/i }));

    await waitFor(() =>
      expect(updateNoteSpy).toHaveBeenCalledWith('p-flush', 'Pending real note'),
    );
    first.unmount();

    // 2. Sample mode stays interactive when real walk is in save-failed without touching store.
    const failedStore = createFakeWalkStore({
      initialSaveState: 'save-failed',
      initialHydration: {
        status: 'ok',
        walk: { id: 'w-fail', jobId: 'Lot Fail', createdAt: 1, updatedAt: 1, status: 'active' },
        photos: [],
      },
    });
    const saveRecentSpy = vi.spyOn(failedStore, 'saveRecentExport');
    const second = renderApp(buildTestDeps(failedStore));
    await waitForReady();
    expect(screen.getByRole('alert')).toHaveTextContent(/save failed/i);

    await second.user.click(screen.getByRole('button', { name: /help and getting started/i }));
    await second.user.click(screen.getByRole('button', { name: /explore sample walk/i }));
    expect(screen.getByLabelText(/sample walk mode/i)).toBeInTheDocument();

    await second.user.click(screen.getByRole('button', { name: /^export pdf$/i }));
    expect(await screen.findByText(/sample pdf ready/i)).toBeInTheDocument();
    expect(saveRecentSpy).not.toHaveBeenCalled();

    const sampleBar = screen.getByRole('region', { name: /sample walk bar/i });
    await second.user.click(within(sampleBar).getByRole('button', { name: /back to my walk/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/save failed/i);
  });
});
