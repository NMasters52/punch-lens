import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PhotoMarkupDialog } from './PhotoMarkupDialog';
import type { PhotoMark, WalkPhoto } from '../types/walk';

afterEach(() => {
  cleanup();
});

const basePhoto: WalkPhoto = {
  id: 'p1',
  walkId: 'w1',
  blob: new Blob(['jpeg'], { type: 'image/jpeg' }),
  mimeType: 'image/jpeg',
  width: 400,
  height: 200,
  note: '',
  createdAt: 1,
  order: 0,
};

function mockCanvasRect(canvas: HTMLElement, width = 400, height = 200) {
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({}),
  });
}

function dragOnCanvas(canvas: HTMLElement, x1: number, y1: number, x2: number, y2: number) {
  fireEvent.pointerDown(canvas, { pointerId: 1, isPrimary: true, clientX: x1, clientY: y1 });
  fireEvent.pointerMove(canvas, { pointerId: 1, isPrimary: true, clientX: x2, clientY: y2 });
  fireEvent.pointerUp(canvas, { pointerId: 1, isPrimary: true, clientX: x2, clientY: y2 });
}

describe('PhotoMarkupDialog', () => {
  it('draws arrow, circle, line, and text marks, supports undo and delete, and saves normalized coords', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    const onClose = vi.fn();

    render(
      <PhotoMarkupDialog photo={basePhoto} displayNumber={2} onSave={onSave} onClose={onClose} />,
    );

    const canvas = screen.getByTestId('markup-canvas');
    mockCanvasRect(canvas, 400, 200);

    // 1. Default tool is Arrow
    dragOnCanvas(canvas, 40, 40, 200, 100);
    expect(screen.getByRole('heading', { name: /mark photo 2 \(1\)/i })).toBeInTheDocument();

    // 2. Circle tool + yellow color
    await user.click(screen.getByRole('button', { name: /^circle$/i }));
    await user.click(screen.getByRole('button', { name: /yellow color/i }));
    dragOnCanvas(canvas, 100, 40, 300, 160);
    expect(screen.getByRole('heading', { name: /mark photo 2 \(2\)/i })).toBeInTheDocument();

    // 3. Line tool
    await user.click(screen.getByRole('button', { name: /^line$/i }));
    dragOnCanvas(canvas, 20, 180, 380, 180);
    expect(screen.getByRole('heading', { name: /mark photo 2 \(3\)/i })).toBeInTheDocument();

    // 4. Undo removes the line
    await user.click(screen.getByRole('button', { name: /^undo$/i }));
    expect(screen.getByRole('heading', { name: /mark photo 2 \(2\)/i })).toBeInTheDocument();

    // 5. Re-add line, then add Text mark
    dragOnCanvas(canvas, 20, 180, 380, 180);
    await user.click(screen.getByRole('button', { name: /^text$/i }));
    fireEvent.pointerDown(canvas, { pointerId: 1, isPrimary: true, clientX: 200, clientY: 100 });
    const textInput = screen.getByLabelText(/label text/i);
    expect(textInput).toHaveFocus();
    await user.type(textInput, 'Scratch');
    await user.click(screen.getByRole('button', { name: /^place$/i }));
    expect(screen.getByRole('heading', { name: /mark photo 2 \(4\)/i })).toBeInTheDocument();

    // 6. Select and delete the line mark
    await user.click(screen.getByRole('button', { name: /move \/ delete/i }));
    fireEvent.pointerDown(canvas, { pointerId: 1, isPrimary: true, clientX: 200, clientY: 180 });
    fireEvent.pointerUp(canvas, { pointerId: 1, isPrimary: true, clientX: 200, clientY: 180 });
    await user.click(screen.getByRole('button', { name: /^delete mark$/i }));
    expect(screen.getByRole('heading', { name: /mark photo 2 \(3\)/i })).toBeInTheDocument();

    // 7. Save
    await user.click(screen.getByRole('button', { name: /^done$/i }));
    expect(onSave).toHaveBeenCalledTimes(1);
    const savedMarks = onSave.mock.calls[0]![1] as PhotoMark[];
    expect(savedMarks).toHaveLength(3);
    expect(savedMarks[0]).toMatchObject({
      kind: 'arrow',
      x1: 0.1,
      y1: 0.2,
      x2: 0.5,
      y2: 0.5,
      color: 'red',
    });
    expect(savedMarks[1]).toMatchObject({
      kind: 'circle',
      cx: expect.closeTo(0.5, 5),
      cy: expect.closeTo(0.5, 5),
      rx: expect.closeTo(0.25, 5),
      ry: expect.closeTo(0.3, 5),
      color: 'yellow',
    });
    expect(savedMarks[2]).toMatchObject({
      kind: 'text',
      x: 0.5,
      y: 0.5,
      text: 'Scratch',
      color: 'yellow',
    });
  });

  it('discards draft edits on Cancel without calling onSave', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(
      <PhotoMarkupDialog photo={basePhoto} displayNumber={1} onSave={onSave} onClose={onClose} />,
    );
    const canvas = screen.getByTestId('markup-canvas');
    mockCanvasRect(canvas, 400, 200);
    dragOnCanvas(canvas, 40, 40, 200, 100);

    await user.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });
});
