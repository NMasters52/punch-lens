import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PhotoCard } from './PhotoCard';
import { MAX_NOTE_CHARS, type WalkPhoto } from '../types/walk';

afterEach(() => {
  cleanup();
});

const photo: WalkPhoto = {
  id: 'p1',
  walkId: 'w1',
  blob: new Blob(['x'], { type: 'image/jpeg' }),
  mimeType: 'image/jpeg',
  width: 10,
  height: 10,
  note: '',
  createdAt: 1,
  order: 0,
};

describe('PhotoCard', () => {
  it('hides the note input by default for empty photos and focuses it on Add note click', async () => {
    const user = userEvent.setup();
    render(
      <PhotoCard
        photo={photo}
        displayNumber={1}
        onNoteChange={() => undefined}
        onRemove={() => undefined}
      />,
    );
    expect(screen.queryByLabelText(/note/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^add note$/i }));
    const area = screen.getByLabelText(/note/i);
    expect(area).toBeInTheDocument();
    expect(area).toHaveFocus();
  });

  it('enforces MAX_NOTE_CHARS in the counter', async () => {
    const user = userEvent.setup();
    const onNoteChange = vi.fn();
    render(
      <PhotoCard
        photo={photo}
        displayNumber={1}
        onNoteChange={onNoteChange}
        onRemove={() => undefined}
      />,
    );
    await user.click(screen.getByRole('button', { name: /^add note$/i }));
    const area = screen.getByLabelText(/note/i);
    await user.type(area, 'a'.repeat(MAX_NOTE_CHARS + 5));
    expect(screen.getByText(`${MAX_NOTE_CHARS} / ${MAX_NOTE_CHARS}`)).toBeInTheDocument();
    expect(onNoteChange).toHaveBeenLastCalledWith('p1', 'a'.repeat(MAX_NOTE_CHARS));
  });

  it('opens immediately without stealing focus when photo already has a note', () => {
    render(
      <PhotoCard
        photo={{ ...photo, note: 'Existing note' }}
        displayNumber={1}
        onNoteChange={() => undefined}
        onRemove={() => undefined}
      />,
    );
    const area = screen.getByLabelText(/note/i);
    expect(area).toHaveValue('Existing note');
    expect(area).not.toHaveFocus();
    expect(screen.queryByRole('button', { name: /^add note$/i })).not.toBeInTheDocument();
  });

  it('allows hiding an empty note input, flushes blur, and restores focus to Add note', async () => {
    const user = userEvent.setup();
    const onNoteBlur = vi.fn();
    render(
      <PhotoCard
        photo={photo}
        displayNumber={1}
        onNoteChange={() => undefined}
        onNoteBlur={onNoteBlur}
        onRemove={() => undefined}
      />,
    );
    await user.click(screen.getByRole('button', { name: /^add note$/i }));
    await user.click(screen.getByRole('button', { name: /^hide note$/i }));

    expect(screen.queryByLabelText(/note/i)).not.toBeInTheDocument();
    expect(onNoteBlur).toHaveBeenCalledWith('p1');
    expect(screen.getByRole('button', { name: /^add note$/i })).toHaveFocus();
  });

  it('keeps populated notes readable when disabled and disables Add note on empty cards', () => {
    const { rerender } = render(
      <PhotoCard
        photo={photo}
        displayNumber={1}
        onNoteChange={() => undefined}
        onRemove={() => undefined}
        disabled
      />,
    );
    expect(screen.getByRole('button', { name: /^add note$/i })).toBeDisabled();

    rerender(
      <PhotoCard
        photo={{ ...photo, note: 'Read-only note' }}
        displayNumber={1}
        onNoteChange={() => undefined}
        onRemove={() => undefined}
        disabled
      />,
    );
    const area = screen.getByLabelText(/note/i);
    expect(area).toHaveValue('Read-only note');
    expect(area).toBeDisabled();
  });
});
