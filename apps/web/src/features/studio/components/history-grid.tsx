import { t } from '@app/lib/i18n';
import { Button } from '@ui/components/Button';
import { DownloadIcon } from '@ui/icons';
import { For, Show } from 'solid-js';
import type { StudioGeneration } from '../core/history';

/**
 * History: media only, five across on desktop, two on a phone. A tile opens
 * the viewer; hovering offers Download.
 */
export function HistoryGrid(props: {
  generations: StudioGeneration[];
  onOpen: (generation: StudioGeneration) => void;
  onDownload: (generation: StudioGeneration) => void;
}) {
  return (
    <div
      class="grid grid-cols-2 gap-0.5 sm:grid-cols-3 lg:grid-cols-5"
      data-testid="studio-history"
    >
      <For each={props.generations}>
        {(generation) => (
          <div class="group relative aspect-square overflow-hidden bg-panel">
            <button
              type="button"
              class="block size-full"
              onClick={() => props.onOpen(generation)}
              aria-label={generation.prompt}
              data-testid="studio-history-tile"
            >
              <Show
                when={generation.mediaType === 'video'}
                fallback={
                  <img
                    src={generation.url}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    class="size-full object-cover"
                  />
                }
              >
                <video
                  src={generation.url}
                  muted
                  playsinline
                  preload="metadata"
                  class="size-full object-cover"
                />
              </Show>
            </button>
            <div class="pointer-events-none absolute top-1.5 right-1.5 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 touch:hidden">
              <Button
                variant="secondary"
                size="icon-sm"
                aria-label={t('studio.download')}
                onClick={() => props.onDownload(generation)}
              >
                <DownloadIcon class="size-4" />
              </Button>
            </div>
          </div>
        )}
      </For>
    </div>
  );
}
