import { t } from '@app/lib/i18n';
import { DialogClosesOnNavigation } from '@components/app/mobile/close-on-navigation';
import { fireAndForget } from '@core/util/fireAndForget';
import XIcon from '@icon/system/regular/x.svg';
import { Dialog } from '@kobalte/core/dialog';
import { Button, Spinner } from '@ui';
import { Match, Show, Switch } from 'solid-js';
import {
  closeQuewdFile,
  type OpenedQuewdFile,
  openedFile,
  openQuewdFile,
  openQuewdFileInBrowser,
  quewdFileFailed,
} from './open-file';

/** The imported file that was opened, over the page it was opened from. */
export function QuewdFileViewer() {
  return (
    <Dialog
      open={openedFile() !== undefined}
      onOpenChange={(open) => {
        if (!open) closeQuewdFile();
      }}
    >
      <DialogClosesOnNavigation />
      <Dialog.Portal>
        <Dialog.Overlay class="fixed inset-0 z-modal scrim-glass" />
        <Show when={openedFile()}>{(opened) => <Viewer {...opened()} />}</Show>
      </Dialog.Portal>
    </Dialog>
  );
}

function Viewer(props: OpenedQuewdFile) {
  return (
    <Dialog.Content
      aria-label={props.file.name}
      class="fixed inset-0 z-modal flex flex-col pt-(--safe-top) pb-(--safe-bottom) outline-none"
      data-quewd-viewer={props.file.id}
    >
      <div class="flex shrink-0 items-center gap-2 border-b border-edge bg-surface p-2 pl-4">
        <Dialog.Title class="min-w-0 flex-1 truncate text-sm font-medium text-ink">
          {props.file.name}
        </Dialog.Title>
        <Show when={props.url && !props.problem}>
          <Button variant="ghost" size="md" onClick={openQuewdFileInBrowser}>
            {t('drive.openInBrowser')}
          </Button>
        </Show>
        <Dialog.CloseButton
          aria-label={t('drive.closeFile')}
          as={Button}
          variant="ghost"
          size="icon-md"
        >
          <XIcon class="pointer-events-none size-4 shrink-0 touch:size-6" />
        </Dialog.CloseButton>
      </div>
      {/* A click beside the file closes it, as beside any dialog. */}
      <div
        class="flex min-h-0 flex-1 items-center justify-center p-4"
        onClick={(event) => {
          if (event.target === event.currentTarget) closeQuewdFile();
        }}
      >
        <Switch
          fallback={
            <div role="status" class="rounded-xl bg-surface p-4">
              <Spinner size="sm" />
            </div>
          }
        >
          <Match when={props.problem || (props.url && props.view === 'other')}>
            <Problem {...props} />
          </Match>
          <Match when={props.view === 'image' && props.url}>
            {(url) => (
              <img
                src={url()}
                alt={props.file.name}
                class="max-h-full max-w-full rounded-lg object-contain"
                onError={() => quewdFileFailed(url())}
              />
            )}
          </Match>
          <Match when={props.view === 'audio' && props.url}>
            {(url) => (
              <audio
                src={url()}
                controls
                autoplay
                class="w-full max-w-lg"
                onError={() => quewdFileFailed(url())}
              />
            )}
          </Match>
          <Match when={props.view === 'video' && props.url}>
            {(url) => (
              <video
                src={url()}
                controls
                autoplay
                playsinline
                class="max-h-full max-w-full rounded-lg bg-[black]"
                onError={() => quewdFileFailed(url())}
              />
            )}
          </Match>
        </Switch>
      </div>
    </Dialog.Content>
  );
}

function Problem(props: OpenedQuewdFile) {
  const retry = () => fireAndForget(openQuewdFile(props.file), 'quewd-file');
  return (
    <div
      role="alert"
      class="flex max-w-sm flex-col items-center gap-3 rounded-xl border border-edge bg-surface p-6 text-center text-sm text-ink"
    >
      <p>
        {t(
          props.problem === 'address'
            ? 'drive.fileNotOpened'
            : 'drive.fileNotShown'
        )}
      </p>
      <div class="flex gap-2">
        <Show when={props.problem}>
          <Button variant="secondary" size="md" onClick={retry}>
            {t('drive.tryAgain')}
          </Button>
        </Show>
        <Show when={props.url}>
          <Button
            variant="secondary"
            size="md"
            onClick={openQuewdFileInBrowser}
          >
            {t('drive.openInBrowser')}
          </Button>
        </Show>
      </div>
    </div>
  );
}
