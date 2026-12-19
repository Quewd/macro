import { createListController } from '@app/components/list';
import {
  resolveEntityActionViewContext,
  toEntityActionListState,
} from '@app/features/next-soup/actions';
import { SoupEntityContextMenu } from '@app/features/soup';
import { t } from '@app/lib/i18n';
import { EntityRowIcon } from '@entity';
import { createMemo, For, Show } from 'solid-js';
import { useDriveView } from '../../context/drive-context';
import {
  type DriveDisplayRow,
  useDriveDisplayItems,
} from './use-drive-display-items';

const SHOWN = 30;

/**
 * Library search's second section: what was uploaded or made in the app and
 * matches the same words, from Drive's own search. One click opens it.
 */
export function UploadsSearchResults(props: { onLeave: () => void }) {
  const { actions } = useDriveView();
  const display = useDriveDisplayItems();
  const rows = createMemo(() => display.items().slice(0, SHOWN));
  // Right-click on a row opens that item's menu, as it does in the list.
  const listController = createListController<DriveDisplayRow>({
    items: rows,
    getKey: (row) => row.id,
    onActivate: ({ item }) => actions.openEntity(item.entity),
  });
  const actionState = toEntityActionListState({
    controller: listController,
    getEntity: (row) => row.entity,
  });
  const actionContext = () =>
    resolveEntityActionViewContext({
      activeListView: 'documents',
      activeTab: 'all',
    });
  return (
    <Show when={rows().length > 0}>
      <section class="mt-5" data-uploads-search="">
        <h2 class="mb-1 px-2 text-xs font-medium tracking-wide text-ink-muted uppercase">
          {t('drive.searchUploads')}
        </h2>
        <ul class="flex flex-col" aria-label={t('drive.searchUploads')}>
          <For each={rows()}>
            {(row) => (
              <li>
                <SoupEntityContextMenu
                  as="div"
                  entity={row.entity}
                  list={actionState}
                  selectedEntities={() => [row.entity]}
                  viewContext={actionContext()}
                  viewedProjectId={undefined}
                >
                  <button
                    type="button"
                    data-uploads-hit={row.id}
                    class="flex w-full min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 text-left not-touch:hover:bg-hover/60 focus-visible:outline-2 focus-visible:outline-accent"
                    title={row.entity.name}
                    onClick={(event) => {
                      actions.openEntity(row.entity, event);
                      if (row.isFolder) props.onLeave();
                    }}
                  >
                    <span class="flex size-10 shrink-0 items-center justify-center rounded-md bg-ink/[0.04]">
                      <EntityRowIcon entity={row.entity} class="size-5" />
                    </span>
                    <span class="truncate text-sm text-ink">
                      {row.entity.name}
                    </span>
                  </button>
                </SoupEntityContextMenu>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}
