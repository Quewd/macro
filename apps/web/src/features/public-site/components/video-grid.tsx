import { LoopVideo } from '@app/features/explore/components/loop-video';
import { A } from '@solidjs/router';
import { cn } from '@ui/utils/classname';
import { For, Show } from 'solid-js';
import type { PublicVideoTile } from '../core/public-pages-model';

/**
 * Portfolio videos as Explore shows them: muted loops with the title over a
 * fade, tall work five across, wide work four across. Each opens the viewer.
 */
export function VideoGrid(props: {
  tiles: readonly PublicVideoTile[];
  tall: boolean;
  testId?: string;
}) {
  return (
    <ul
      class={cn(
        'grid gap-3',
        props.tall
          ? 'grid-cols-2 @xl:grid-cols-3 @3xl:grid-cols-4 @5xl:grid-cols-5'
          : 'grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-3 @6xl:grid-cols-4'
      )}
      data-testid={props.testId}
    >
      <For each={props.tiles}>
        {(tile) => (
          <li>
            <A
              href={tile.href}
              class={cn(
                'group relative block overflow-hidden rounded-lg bg-skeleton',
                tile.tall ? 'aspect-[9/16]' : 'aspect-video'
              )}
              data-testid="public-video-tile"
            >
              <LoopVideo src={tile.media.src} poster={tile.media.poster} />
              <div class="absolute inset-x-0 bottom-0 flex flex-col bg-linear-to-t from-page/85 to-transparent p-2.5 pt-8">
                <span class="truncate font-semibold text-ink text-sm">
                  {tile.title}
                </span>
                <Show when={tile.client}>
                  <span class="truncate text-ink-muted text-xs">
                    {tile.client}
                  </span>
                </Show>
              </div>
            </A>
          </li>
        )}
      </For>
    </ul>
  );
}
