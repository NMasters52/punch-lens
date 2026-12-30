import { useEffect, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { WalkPhoto } from '../types/walk';
import { AnnotatedPhotoThumbnail } from './AnnotatedPhoto';
import { PhotoCard } from './PhotoCard';

type PhotoQueueProps = {
  photos: WalkPhoto[];
  onNoteChange: (photoId: string, note: string) => void;
  onNoteBlur?: (photoId: string) => void;
  onRemove: (photoId: string) => void;
  onMark?: (photoId: string) => void;
  onReorder?: (orderedPhotoIds: string[]) => void;
  disabled?: boolean;
  reorderDisabled?: boolean;
  removingId?: string | null;
  removingIds?: ReadonlySet<string>;
};

type SortablePhotoCardProps = {
  photo: WalkPhoto;
  displayNumber: number;
  onNoteChange: (photoId: string, note: string) => void;
  onNoteBlur?: (photoId: string) => void;
  onRemove: (photoId: string) => void;
  onMark?: (photoId: string) => void;
  onMoveToTop?: (photoId: string) => void;
  canMoveToTop: boolean;
  sortableDisabled: boolean;
  moving: boolean;
  onToggleMove?: () => void;
  disabled?: boolean;
  removing?: boolean;
};

function SortablePhotoCard({
  photo,
  displayNumber,
  onNoteChange,
  onNoteBlur,
  onRemove,
  onMark,
  onMoveToTop,
  canMoveToTop,
  sortableDisabled,
  moving,
  onToggleMove,
  disabled,
  removing,
}: SortablePhotoCardProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: photo.id, disabled: { draggable: sortableDisabled || !moving, droppable: sortableDisabled } });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <PhotoCard
      photo={photo}
      displayNumber={displayNumber}
      onNoteChange={onNoteChange}
      onNoteBlur={onNoteBlur}
      onRemove={onRemove}
      onMark={onMark}
      onMoveToTop={onMoveToTop}
      canMoveToTop={canMoveToTop}
      onToggleMove={onToggleMove}
      dragHandleProps={
        moving
          ? {
              ref: setActivatorNodeRef,
              ...attributes,
              ...listeners,
            }
          : undefined
      }
      dragDisabled={sortableDisabled}
      isDragging={isDragging}
      containerRef={setNodeRef}
      containerStyle={style}
      disabled={disabled}
      removing={removing}
    />
  );
}

function DragPreviewCard({ photo, displayNumber }: { photo: WalkPhoto; displayNumber: number }) {
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(photo.blob);
    setThumbUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo.blob, photo.id]);

  return (
    <div className="flex items-center gap-3 rounded-lg border-2 border-foreground bg-card p-3 shadow-lg">
      <AnnotatedPhotoThumbnail
        src={thumbUrl}
        alt=""
        width={photo.width}
        height={photo.height}
        marks={photo.marks}
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">Photo {displayNumber}</p>
        {photo.note ? (
          <p className="mt-1 truncate text-xs text-muted">{photo.note}</p>
        ) : null}
      </div>
    </div>
  );
}

export function PhotoQueue({
  photos,
  onNoteChange,
  onNoteBlur,
  onRemove,
  onMark,
  onReorder,
  disabled,
  reorderDisabled,
  removingId,
  removingIds,
}: PhotoQueueProps) {
  const [activeId, setActiveId] = useState<string | null>(null);

  const [movingId, setMovingId] = useState<string | null>(null);
  useEffect(() => {
    if (disabled || reorderDisabled || photos.length < 2 || !photos.some(p => p.id === movingId)) {
      setMovingId(null);
    }
  }, [disabled, reorderDisabled, photos, movingId]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  if (photos.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card px-4 py-10 text-center">
        <p className="font-semibold">No photos yet</p>
        <p className="mt-1 text-sm text-muted">Take a photo or add one from your library to begin.</p>
      </div>
    );
  }

  const sorted = [...photos].sort((a, b) => a.order - b.order);
  const canReorder = Boolean(onReorder) && sorted.length > 1;
  const effectiveReorderDisabled = Boolean(disabled || reorderDisabled || !canReorder);

  const isRemoving = (id: string) =>
    removingIds ? removingIds.has(id) : removingId === id;

  const handleDragStart = (event: DragStartEvent) => {
    setActiveId(String(event.active.id));
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveId(null);
    setMovingId(null);
    if (!onReorder || effectiveReorderDisabled || event.active.id !== movingId) return;
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = sorted.findIndex((p) => p.id === active.id);
    const newIndex = sorted.findIndex((p) => p.id === over.id);
    if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return;
    const nextOrder = arrayMove(sorted, oldIndex, newIndex).map((p) => p.id);
    onReorder(nextOrder);
  };

  const handleMoveToTop = (photoId: string) => {
    if (!onReorder || effectiveReorderDisabled) return;
    if (photoId !== movingId) return;
    setMovingId(null);
    const currentIndex = sorted.findIndex((p) => p.id === photoId);
    if (currentIndex <= 0) return;
    const nextOrder = arrayMove(sorted, currentIndex, 0).map((p) => p.id);
    onReorder(nextOrder);
  };

  const activeIndex = activeId ? sorted.findIndex((p) => p.id === activeId) : -1;
  const activePhoto = activeIndex >= 0 ? sorted[activeIndex] : null;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis]}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => { setActiveId(null); setMovingId(null); }}
    >
      <SortableContext items={sorted.map((p) => p.id)} strategy={verticalListSortingStrategy}>
        <ul className="mb-4 flex flex-col gap-3" aria-label="Photo queue">
          {sorted.map((photo, index) => (
            <SortablePhotoCard
              key={photo.id}
              photo={photo}
              displayNumber={photo.order + 1}
              onNoteChange={onNoteChange}
              onNoteBlur={onNoteBlur}
              onRemove={onRemove}
              onMark={onMark}
              onMoveToTop={onReorder ? handleMoveToTop : undefined}
              canMoveToTop={index > 0 && !effectiveReorderDisabled}
              sortableDisabled={effectiveReorderDisabled}
              moving={movingId === photo.id && !effectiveReorderDisabled}
              onToggleMove={canReorder ? () => setMovingId(movingId === photo.id ? null : photo.id) : undefined}
              disabled={disabled}
              removing={isRemoving(photo.id)}
            />
          ))}
        </ul>
      </SortableContext>
      <DragOverlay zIndex={20}>
        {activePhoto ? (
          <DragPreviewCard photo={activePhoto} displayNumber={activePhoto.order + 1} />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
