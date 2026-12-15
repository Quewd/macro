import { t } from '@app/lib/i18n';
import { cn } from '@ui';
import { For, Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import type { DriveCategoryCard } from '../../views/shared/use-drive-category-cards';

/**
 * The Assets-root landing: the sidebar's top-level entries as cards. Shared by
 * the desktop workspace and the phone view so the two never drift. Opening a
 * card drills into that category; files appear only once you are inside one.
 */
export function DriveCategoryCards(props: { cards: DriveCategoryCard[] }) {
  return (
    <div
      aria-label={t('drive.categoriesLabel')}
      class="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4"
    >
      <For each={props.cards}>
        {(card) => (
          <button
            type="button"
            data-testid={`drive-category-${card.id}`}
            onClick={card.onOpen}
            class={cn(
              'flex min-h-24 flex-col justify-between gap-3 rounded-2xl',
              'bg-panel p-4 text-left outline-offset-2',
              'transition-colors hover:bg-chrome focus-visible:outline-2',
              'focus-visible:outline-accent motion-reduce:transition-none'
            )}
          >
            <span class="flex items-center justify-between gap-2">
              <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent/12 text-accent">
                <Dynamic
                  component={card.icon}
                  class="size-5"
                  aria-hidden="true"
                />
              </span>
              <Show when={(card.count ?? 0) > 0}>
                <span class="rounded-full bg-edge-muted px-1.5 text-[11px] leading-4 tabular-nums text-ink-subtle">
                  {card.count}
                </span>
              </Show>
            </span>
            <span class="min-w-0 truncate text-sm font-semibold text-ink">
              {card.label}
            </span>
          </button>
        )}
      </For>
    </div>
  );
}
