import {
  ImportedCategoryRow,
  ImportedColumns,
} from '@app/features/quewd-data/imported-list';
import { t } from '@app/lib/i18n';
import { EntityIcon } from '@core/component/EntityIcon';
import { ComposerSurface } from '@ui';
import { For, type JSX, Show } from 'solid-js';
import type { DriveViewMode } from '../../core/drive-view-mode';
import type {
  DriveCategoryCard,
  DriveRootFolder,
} from '../../views/shared/use-drive-category-cards';

/** An item on the landing, for its right-click menu. */
export type LandingItem =
  | { kind: 'card'; card: DriveCategoryCard; grid: boolean }
  | { kind: 'folder'; folder: DriveRootFolder; grid: boolean };

/**
 * The Assets-root landing: the sidebar's top-level entries, drawn as the same
 * folders the list and grid show. Shared by the desktop workspace and the
 * phone view so the two never drift. Opening one drills into that category;
 * files appear only once you are inside one.
 */
export function DriveCategoryCards(props: {
  cards: DriveCategoryCard[];
  /** The owner's own top-level folders, listed after the categories. */
  folders?: DriveRootFolder[];
  mode: DriveViewMode;
  /** Wraps each item in its right-click menu; the landing has none without it. */
  itemMenu?: (item: LandingItem, children: JSX.Element) => JSX.Element;
}) {
  const withMenu = (item: LandingItem, children: JSX.Element) =>
    props.itemMenu ? props.itemMenu(item, children) : children;
  return (
    <Show
      when={props.mode === 'grid'}
      fallback={
        <div aria-label={t('drive.categoriesLabel')} role="table">
          <ImportedColumns sortable={false} />
          <For each={props.cards}>
            {(card) =>
              withMenu(
                { kind: 'card', card, grid: false },
                <ImportedCategoryRow
                  testId={`drive-category-${card.id}`}
                  name={card.label}
                  count={card.count}
                  created={card.createdAt}
                  onOpen={card.onOpen}
                />
              )
            }
          </For>
          <For each={props.folders ?? []}>
            {(folder) =>
              withMenu(
                { kind: 'folder', folder, grid: false },
                <ImportedCategoryRow
                  testId={`drive-root-folder-${folder.id}`}
                  name={folder.label}
                  created={folder.createdAt}
                  onOpen={folder.onOpen}
                />
              )
            }
          </For>
        </div>
      }
    >
      <div
        aria-label={t('drive.categoriesLabel')}
        class="grid grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))] gap-2.5 p-4"
      >
        <For each={props.cards}>
          {(card) =>
            withMenu(
              { kind: 'card', card, grid: true },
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
            )
          }
        </For>
        <For each={props.folders ?? []}>
          {(folder) =>
            withMenu(
              { kind: 'folder', folder, grid: true },
              <ComposerSurface
                as="div"
                class="h-16 min-w-0 rounded-xl transition-colors not-touch:hover:bg-hover"
              >
                <button
                  type="button"
                  data-testid={`drive-root-folder-${folder.id}`}
                  onClick={folder.onOpen}
                  class="flex size-full min-w-0 items-center gap-3 rounded-xl px-3.5 text-left outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-inset/70 text-ink">
                    <EntityIcon targetType="project" class="size-4.5" />
                  </span>
                  <span class="min-w-0 flex-1 truncate text-sm leading-5 font-medium text-ink">
                    {folder.label}
                  </span>
                </button>
              </ComposerSurface>
            )
          }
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
