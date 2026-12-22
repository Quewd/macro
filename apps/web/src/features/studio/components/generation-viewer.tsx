import { formatLocale, t } from '@app/lib/i18n';
import { Button } from '@ui/components/Button';
import { CopyButton } from '@ui/components/CopyButton';
import { Dialog } from '@ui/components/Dialog';
import {
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  FolderIcon,
  LoadingIcon,
  TrashIcon,
  VideoFileIcon,
} from '@ui/icons';
import { Show } from 'solid-js';
import type { StudioGeneration } from '../core/history';

const createdFormat = () =>
  new Intl.DateTimeFormat(formatLocale(), {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

/**
 * One generation, large, with its prompt and details beside it. The footer
 * follows the reference layout: Turn to video first, then Recreate and
 * Reference, then Download and the rest.
 */
export function GenerationViewer(props: {
  generation: StudioGeneration | undefined;
  onClose: () => void;
  onTurnToVideo: (generation: StudioGeneration) => void;
  onRecreate: (generation: StudioGeneration) => void;
  onReference: (generation: StudioGeneration) => void;
  onDownload: (generation: StudioGeneration) => void;
  onSaveToAssets: (generation: StudioGeneration) => void;
  onOpenInAssets: (documentId: string) => void;
  onRemove: (generation: StudioGeneration) => void;
  saving: (id: string) => boolean;
  saveFailed: (id: string) => boolean;
  canReference: boolean;
  /** Whether the video tool can make clips here; hides Turn to video when not. */
  canTurnToVideo: boolean;
}) {
  return (
    <Dialog
      open={props.generation !== undefined}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      aria-label={t('studio.history')}
      class="w-[min(1100px,94vw)] max-w-none"
    >
      <Show when={props.generation}>
        {(generation) => (
          <div
            class="flex max-h-[85vh] flex-col md:flex-row"
            data-testid="studio-viewer"
          >
            <div class="flex min-h-0 flex-1 items-center justify-center bg-page p-2">
              <Show
                when={generation().mediaType === 'video'}
                fallback={
                  <img
                    src={generation().url}
                    alt={generation().prompt}
                    class="max-h-[80vh] max-w-full object-contain"
                  />
                }
              >
                <video
                  src={generation().url}
                  controls
                  muted
                  playsinline
                  class="max-h-[80vh] max-w-full"
                />
              </Show>
            </div>
            <aside class="flex w-full shrink-0 flex-col gap-4 overflow-y-auto p-4 md:w-80">
              <div class="flex items-center justify-between">
                <span class="font-semibold text-ink text-sm">
                  {t('studio.viewer_prompt')}
                </span>
                <div class="flex items-center gap-1">
                  <CopyButton
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('studio.copyPrompt')}
                    icon={<CopyIcon class="size-4" />}
                    onClick={async () => {
                      await navigator.clipboard.writeText(generation().prompt);
                      return true;
                    }}
                  />
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('studio.close')}
                    onClick={() => props.onClose()}
                  >
                    <CloseIcon class="size-4" />
                  </Button>
                </div>
              </div>
              <p class="whitespace-pre-wrap text-ink text-sm leading-relaxed">
                {generation().prompt}
              </p>
              <div class="flex flex-col gap-2 border-edge-muted border-t pt-3">
                <span class="font-semibold text-ink text-sm">
                  {t('studio.viewer_details')}
                </span>
                <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                  <dt class="text-ink-muted">{t('studio.model')}</dt>
                  <dd class="text-ink">{modelLabel(generation().model)}</dd>
                  <Show when={generation().width && generation().height}>
                    <dt class="text-ink-muted">{t('studio.viewer_size')}</dt>
                    <dd class="text-ink tabular-nums">
                      {generation().width} × {generation().height}
                    </dd>
                  </Show>
                  <dt class="text-ink-muted">{t('studio.viewer_created')}</dt>
                  <dd class="text-ink">
                    {createdFormat().format(new Date(generation().createdAt))}
                  </dd>
                </dl>
              </div>
              <div class="mt-auto flex flex-col gap-2 pt-2">
                <Show when={props.canTurnToVideo}>
                  <Button
                    variant="primary"
                    size="md"
                    fullWidth
                    onClick={() => props.onTurnToVideo(generation())}
                  >
                    <VideoFileIcon class="size-4" />
                    {t('studio.turnToVideo')}
                  </Button>
                </Show>
                <div class="grid grid-cols-2 gap-2">
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => props.onRecreate(generation())}
                    data-testid="studio-recreate"
                  >
                    {t('studio.recreate')}
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    disabled={!props.canReference || !generation().staticFileId}
                    onClick={() => props.onReference(generation())}
                  >
                    {t('studio.reference')}
                  </Button>
                </div>
                <div class="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="md"
                    class="flex-1"
                    onClick={() => props.onDownload(generation())}
                  >
                    <DownloadIcon class="size-4" />
                    {t('studio.download')}
                  </Button>
                  <Show
                    when={generation().documentId}
                    fallback={
                      <Button
                        variant="secondary"
                        size="icon-md"
                        aria-label={t('studio.saveToAssets')}
                        title={t('studio.saveToAssets')}
                        disabled={props.saving(generation().id)}
                        onClick={() => props.onSaveToAssets(generation())}
                        data-testid="studio-save-assets"
                      >
                        <Show
                          when={props.saving(generation().id)}
                          fallback={<FolderIcon class="size-4" />}
                        >
                          <LoadingIcon class="size-4 animate-spin" />
                        </Show>
                      </Button>
                    }
                  >
                    {(documentId) => (
                      <Button
                        variant="secondary"
                        size="icon-md"
                        aria-label={t('studio.openInAssets')}
                        title={t('studio.openInAssets')}
                        onClick={() => props.onOpenInAssets(documentId())}
                        data-testid="studio-open-assets"
                      >
                        <FolderIcon class="size-4 text-accent" />
                      </Button>
                    )}
                  </Show>
                  <Button
                    variant="secondary"
                    size="icon-md"
                    aria-label={t('studio.remove')}
                    title={t('studio.remove')}
                    onClick={() => props.onRemove(generation())}
                  >
                    <TrashIcon class="size-4" />
                  </Button>
                </div>
                <Show when={props.saveFailed(generation().id)}>
                  <p class="text-failure text-xs" role="alert">
                    {t('studio.saveFailed')}
                  </p>
                </Show>
                <Show when={generation().documentId}>
                  <p class="text-accent text-xs" data-testid="studio-in-assets">
                    {t('studio.savedToAssets')}
                  </p>
                </Show>
              </div>
            </aside>
          </div>
        )}
      </Show>
    </Dialog>
  );
}

/** A model id's real name; unknown ids show as they are. */
function modelLabel(model: string): string {
  return model === 'nano-banana' ? 'Nano Banana' : model;
}
