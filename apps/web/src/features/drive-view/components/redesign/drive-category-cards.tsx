import { t } from '@app/lib/i18n';
import { EntityIcon } from '@core/component/EntityIcon';
import { ComposerSurface } from '@ui';
import { For, Show } from 'solid-js';
import type { DriveViewMode } from '../../core/drive-view-mode';
import type { DriveCategoryCard } from '../../views/shared/use-drive-category-cards';

/**
 * The Assets-root landing: the sidebar's top-level entries, drawn as the same
 * folders the list and grid show. Shared by the desktop workspace and the
 * phone view so the two never drift. Opening one drills into that category;
 * files appear only once you are inside one.
 */
export function DriveCategoryCards(props: {
  cards: DriveCategoryCard[];
  mode: DriveViewMode;
}) {
  return (
    <Show
      when={props.mode === 'grid'}
      fallback={
        <div aria-label={t('drive.categoriesLabel')} class="py-1">
          <For each={props.cards}>
            {(card) => (
              <button
                type="button"
                data-testid={`drive-category-${card.id}`}
                onClick={card.onOpen}
                class="flex h-11 w-full min-w-0 items-center gap-2.5 px-3 text-left text-sm -outline-offset-2 transition-colors not-touch:hover:bg-hover/60 focus-visible:outline-2 focus-visible:outline-accent"
              >
                <span class="flex size-5 shrink-0 items-center justify-center">
                  <EntityIcon targetType="project" />
                </span>
                <span class="min-w-0 flex-1 truncate font-medium text-ink">
                  {card.label}
                </span>
                <CardCount count={card.count} />
              </button>
            )}
          </For>
        </div>
      }
    >
      <div
        aria-label={t('drive.categoriesLabel')}
        class="grid grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))] gap-2.5 p-4"
      >
        <For each={props.cards}>
          {(card) => (
            <ComposerSurface
              as="div"
              class="h-16 min-w-0 rounded-xl transition-colors not-touch:hover:bg-hover"
            >
              <button
                type="button"
                data-testid={`drive-category-${card.id}`}
                onClick={card.onOpen}
                class="flex size-full min-w-0 items-center gap-3 rounded-xl px-3.5 text-left outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent"
              >
                <span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-inset/70 text-ink">
                  <EntityIcon targetType="project" class="size-4.5" />
                </span>
                <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span class="truncate text-sm leading-5 font-medium text-ink">
                    {card.label}
                  </span>
                  <span class="text-xs leading-4 text-ink-muted">
                    {t('drive.kindFolder')}
                  </span>
                </span>
                <CardCount count={card.count} />
              </button>
            </ComposerSurface>
          )}
        </For>
      </div>
    </Show>
  );
}

function CardCount(props: { count?: number }) {
  return (
    <Show when={(props.count ?? 0) > 0}>
      <span class="shrink-0 rounded-full bg-inset px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-ink-muted">
        {props.count}
      </span>
    </Show>
  );
}
