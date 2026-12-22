import { t } from '@app/lib/i18n';
import { MediaViewerDialog } from '@channel/Media/MediaViewerDialog';
import type { MediaItem } from '@channel/Media/media-items';
import { Button, Spinner } from '@ui';
import { createMemo, Show } from 'solid-js';
import {
  closeQuewdFile,
  openQuewdFileInBrowser,
  quewdFileFailed,
  quewdFileLoaded,
  quewdFilePlayed,
  quewdViewer,
  retryQuewdFile,
  showQuewdFile,
  type ViewedQuewdFile,
} from './open-file';

/** The imported file that was opened, in the app's media viewer. */
export function QuewdFileViewer() {
  // Only the file on screen gets its message and buttons; a folder can hold
  // thousands of files, and the rest only need to be counted.
  // While closing, the last files stay so the dialog can animate out.
  const items = createMemo((last: MediaItem[]) => {
    const viewer = quewdViewer();
    if (!viewer) return last;
    return viewer.files.map((entry, index): MediaItem => {
      const src = entry.problem ? '' : (entry.url ?? '');
      const item: MediaItem = {
        id: entry.file.id,
        kind: entry.view === 'image' ? 'image' : 'video',
        src,
        fullSrc: src,
        title: entry.file.name,
        download: null,
      };
      if (index !== viewer.index) return item;
      return {
        ...item,
        startAt: entry.startAt,
        notice:
          entry.problem || entry.view === 'other' ? (
            <Problem {...entry} />
          ) : entry.url ? undefined : (
            <div role="status" class="rounded-xl bg-surface p-4">
              <Spinner size="sm" />
            </div>
          ),
        onLoadError: (at, network) =>
          quewdFileFailed(entry.file.id, at, network),
        onLoaded: (width) => quewdFileLoaded(entry.file.id, width),
        onPlaying: () => quewdFilePlayed(entry.file.id),
        actions: (
          <Show when={entry.url && !entry.problem}>
            <Button
              variant="ghost"
              size="md"
              onClick={() => openQuewdFileInBrowser(entry.file.id)}
            >
              {t('drive.openInBrowser')}
            </Button>
          </Show>
        ),
      };
    });
  }, []);
  return (
    <MediaViewerDialog
      items={items}
      open={quewdViewer() !== undefined}
      onOpenChange={(open) => {
        if (!open) closeQuewdFile();
      }}
      currentIndex={() => quewdViewer()?.index ?? 0}
      onCurrentIndexChange={showQuewdFile}
    />
  );
}

function Problem(props: ViewedQuewdFile) {
  return (
    <div
      role="alert"
      class="flex max-w-sm flex-col items-center gap-3 rounded-xl border border-edge bg-surface p-6 text-center text-sm text-ink"
    >
      <p class="font-medium">{props.file.name}</p>
      <p>
        {t(
          props.problem === 'address'
            ? 'drive.fileNotOpened'
            : 'drive.fileNotShown'
        )}
      </p>
      <div class="flex gap-2">
        <Show when={props.problem}>
          <Button
            variant="secondary"
            size="md"
            onClick={() => retryQuewdFile(props.file.id)}
          >
            {t('drive.tryAgain')}
          </Button>
        </Show>
        <Show when={props.url}>
          <Button
            variant="secondary"
            size="md"
            onClick={() => openQuewdFileInBrowser(props.file.id)}
          >
            {t('drive.openInBrowser')}
          </Button>
        </Show>
      </div>
    </div>
  );
}
