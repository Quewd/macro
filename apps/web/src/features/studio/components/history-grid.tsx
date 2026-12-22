import { t } from '@app/lib/i18n';
import { cn } from '@ui';
import { Button } from '@ui/components/Button';
import { DownloadIcon } from '@ui/icons';
import { For, Show } from 'solid-js';
import type { StudioGeneration } from '../core/history';

type TileActions = {
  onOpen: (generation: StudioGeneration) => void;
  onDownload: (generation: StudioGeneration) => void;
};

/** Width over height; a shape we cannot read shows square. */
function shapeOf(generation: StudioGeneration): number {
  const [width, height] = (generation.aspectRatio ?? '').split(':').map(Number);
  return width > 0 && height > 0 ? width / height : 1;
}

/**
 * The newest result, big and centered in its own shape (Eric 2026-12-21),
 * then the rest of History: media only, five across on desktop, two on a
 * phone. A picture opens the viewer; hovering offers Download.
 */
export function HistoryGrid(
  props: { generations: StudioGeneration[] } & TileActions
) {
  return (
    <div data-testid="studio-history">
      <Show when={props.generations[0]}>
        {(newest) => (
          <div class="flex justify-center px-3 pb-3">
            <div
              data-testid="studio-newest"
              style={{
                'aspect-ratio': shapeOf(newest()),
                width: `min(100%, calc(62dvh * ${shapeOf(newest())}))`,
              }}
            >
              <Tile
                generation={newest()}
                class="size-full rounded-2xl"
                onOpen={props.onOpen}
                onDownload={props.onDownload}
              />
            </div>
          </div>
        )}
      </Show>
      <div class="grid grid-cols-2 gap-0.5 sm:grid-cols-3 lg:grid-cols-5">
        <For each={props.generations.slice(1)}>
          {(generation) => (
            <Tile
              generation={generation}
              class="aspect-square"
              onOpen={props.onOpen}
              onDownload={props.onDownload}
            />
          )}
        </For>
      </div>
    </div>
  );
}

function Tile(
  props: { generation: StudioGeneration; class: string } & TileActions
) {
  return (
    <div class={cn('group relative overflow-hidden bg-panel', props.class)}>
      <button
        type="button"
        class="block size-full"
        onClick={() => props.onOpen(props.generation)}
        aria-label={props.generation.prompt}
        data-testid="studio-history-tile"
      >
        <Show
          when={props.generation.mediaType === 'video'}
          fallback={
            <img
              src={props.generation.url}
              alt=""
              loading="lazy"
              decoding="async"
              class="size-full object-cover"
            />
          }
        >
          <video
            src={props.generation.url}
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
          onClick={() => props.onDownload(props.generation)}
        >
          <DownloadIcon class="size-4" />
        </Button>
      </div>
    </div>
  );
}
