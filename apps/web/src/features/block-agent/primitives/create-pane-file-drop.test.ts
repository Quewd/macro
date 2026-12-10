import { createRoot } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { carriesFiles, createPaneFileDrop } from './create-pane-file-drop';

vi.mock('@core/util/upload', () => ({ handleFileFolderDrop: vi.fn() }));

const transfer = (types: string[], files: File[] = []) =>
  ({
    types,
    files,
    items: [],
    dropEffect: 'none',
  }) as unknown as DataTransfer;

const dragEvent = (dataTransfer: DataTransfer) =>
  ({ dataTransfer, preventDefault: vi.fn() }) as unknown as DragEvent;

describe('createPaneFileDrop', () => {
  it('shows only for OS file drags and forwards dropped files', () => {
    createRoot((dispose) => {
      const onFiles = vi.fn();
      const drop = createPaneFileDrop({ enabled: () => true, onFiles });
      drop.handlers.onDragEnter(dragEvent(transfer(['text/plain'])));
      expect(drop.isDraggedOver()).toBe(false);

      drop.handlers.onDragEnter(dragEvent(transfer(['Files'])));
      drop.handlers.onDragEnter(dragEvent(transfer(['Files'])));
      drop.handlers.onDragLeave();
      expect(drop.isDraggedOver()).toBe(true);
      drop.handlers.onDragLeave();
      expect(drop.isDraggedOver()).toBe(false);

      const file = new File(['x'], 'a.txt');
      drop.handlers.onDragEnter(dragEvent(transfer(['Files'])));
      const event = dragEvent(transfer(['Files'], [file]));
      drop.handlers.onDrop(event);
      expect(event.preventDefault).toHaveBeenCalled();
      expect(drop.isDraggedOver()).toBe(false);
      expect(onFiles).toHaveBeenCalledWith([file]);
      dispose();
    });
  });

  it('ignores drags while disabled', () => {
    createRoot((dispose) => {
      const onFiles = vi.fn();
      const drop = createPaneFileDrop({ enabled: () => false, onFiles });
      drop.handlers.onDragEnter(dragEvent(transfer(['Files'])));
      expect(drop.isDraggedOver()).toBe(false);
      drop.handlers.onDrop(
        dragEvent(transfer(['Files'], [new File(['x'], 'a.txt')]))
      );
      expect(onFiles).not.toHaveBeenCalled();
      dispose();
    });
  });

  it('reads Files from the transfer types', () => {
    expect(carriesFiles(transfer(['Files']))).toBe(true);
    expect(carriesFiles(transfer(['application/x-quewd-internal']))).toBe(
      false
    );
    expect(carriesFiles(undefined)).toBe(false);
  });
});
