/**
 * Drop files anywhere on the Q chat pane, not only on the composer box.
 * Only OS file drags count (`Files` in the transfer types): Quewd's own item
 * drags keep going to the composer's mention drop. The composer's drop zone
 * stops propagation of its own drag events, so a drop on the composer is
 * handled there once and never reaches this pane.
 */
import { extractFileSystemEntries } from '@core/util/dataTransfer';
import { fireAndForget } from '@core/util/fireAndForget';
import { handleFileFolderDrop } from '@core/util/upload';
import { createSignal } from 'solid-js';

export const PANE_DROP_HINT = 'Drop files to send to quewd';

export const carriesFiles = (transfer: DataTransfer | null | undefined) =>
  !!transfer && Array.from(transfer.types ?? []).includes('Files');

export function createPaneFileDrop(options: {
  enabled: () => boolean;
  onFiles: (files: File[]) => void;
}) {
  const [isDraggedOver, setIsDraggedOver] = createSignal(false);
  let depth = 0;
  const reset = () => {
    depth = 0;
    setIsDraggedOver(false);
  };

  const onDragEnter = (event: DragEvent) => {
    if (!options.enabled() || !carriesFiles(event.dataTransfer)) return;
    event.preventDefault();
    depth += 1;
    setIsDraggedOver(true);
  };
  const onDragOver = (event: DragEvent) => {
    if (!options.enabled() || !carriesFiles(event.dataTransfer)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  };
  const onDragLeave = () => {
    if (!isDraggedOver()) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) setIsDraggedOver(false);
  };
  const onDrop = (event: DragEvent) => {
    const transfer = event.dataTransfer;
    if (!carriesFiles(transfer)) return;
    event.preventDefault();
    reset();
    if (!options.enabled() || !transfer) return;
    const { fileEntries, directoryEntries } =
      extractFileSystemEntries(transfer);
    if (fileEntries.length > 0 || directoryEntries.length > 0) {
      // Folders win, as in the composer's own drop: a folder and its
      // selected contents would otherwise upload twice.
      fireAndForget(
        handleFileFolderDrop(
          directoryEntries.length > 0 ? [] : fileEntries,
          directoryEntries,
          (entries) => options.onFiles(entries.map((entry) => entry.file))
        ),
        'agent-pane-drop'
      );
      return;
    }
    const files = Array.from(transfer.files ?? []);
    if (files.length > 0) options.onFiles(files);
  };

  return {
    isDraggedOver,
    reset,
    handlers: { onDragEnter, onDragOver, onDragLeave, onDrop },
  };
}
