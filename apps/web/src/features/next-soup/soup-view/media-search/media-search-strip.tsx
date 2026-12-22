import { DriveThumbnail } from '@app/features/drive-view/thumbnails/drive-thumbnail';
import { quewdFileAsEntity } from '@app/features/quewd-data/imported-media';
import { openQuewdFile } from '@app/features/quewd-data/open-file';
import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { EntityRowIcon } from '@entity';
import type { MediaSearchQuewdFile } from '@service-search/client';
import { cn } from '@ui';
import { type Accessor, For, Show } from 'solid-js';
import {
  clockLabel,
  matchedQuewdFile,
  matchSeconds,
} from './media-search-files';

/**
 * Opens a matched file in the app's media viewer, a video at its matching
 * time, with the strip's other matches a step away.
 */
function openMatch(
  match: MediaSearchQuewdFile,
  matches: readonly MediaSearchQuewdFile[]
) {
  return openQuewdFile(matchedQuewdFile(match), matches.map(matchedQuewdFile), {
    startAt: matchSeconds(match),
  });
}

/**
 * Imported photos and videos whose picture matches the typed words: one
 * short row above the results, a video's tile showing where in it the match
 * is. Renders nothing when there are no matches, whatever the reason.
 */
export function MediaSearchStrip(props: {
  files: Accessor<MediaSearchQuewdFile[]>;
}) {
  return (
    <Show when={props.files().length > 0}>
      <section
        data-media-search-strip
        aria-label={t('searchResults.inYourFiles')}
        class="shrink-0 px-3 py-2"
      >
        <div class="pb-1.5 text-xs font-medium text-ink-muted">
          {t('searchResults.inYourFiles')}
        </div>
        <div class="flex gap-2 overflow-x-auto pb-1">
          <For each={props.files()}>
            {(match) => {
              const file = () => matchedQuewdFile(match);
              const seconds = () => matchSeconds(match);
              return (
                <button
                  type="button"
                  data-media-search-file={match.fileId}
                  onClick={() =>
                    fireAndForget(
                      openMatch(match, props.files()),
                      'media-search'
                    )
                  }
                  class={cn(
                    'group/tile flex w-32 shrink-0 flex-col overflow-hidden rounded-xl text-left',
                    'transition-colors not-touch:hover:bg-hover',
                    'focus-visible:outline-2 focus-visible:outline-accent'
                  )}
                >
                  <div class="relative flex h-20 w-full items-center justify-center overflow-hidden rounded-t-xl border-b border-edge-muted/60 bg-ink/[0.03]">
                    <DriveThumbnail
                      quewdFile={file()}
                      fallback={
                        <div class="flex size-10 items-center justify-center rounded-xl border border-edge-muted/80 bg-surface/90 shadow-xs">
                          <span class="size-5">
                            <EntityRowIcon entity={quewdFileAsEntity(file())} />
                          </span>
                        </div>
                      }
                    />
                    <Show when={seconds() !== undefined}>
                      <span class="absolute right-1.5 bottom-1.5 rounded-md border border-edge-muted/80 bg-surface/85 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-ink-muted">
                        {clockLabel(seconds() ?? 0)}
                      </span>
                    </Show>
                  </div>
                  <span class="min-w-0 truncate px-2 py-1.5 text-xs font-medium text-ink">
                    {match.name}
                  </span>
                </button>
              );
            }}
          </For>
        </div>
      </section>
    </Show>
  );
}
