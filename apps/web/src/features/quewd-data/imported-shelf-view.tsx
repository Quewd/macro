import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { EntityRowIcon } from '@entity';
import StarFillIcon from '@icon/system/fill/star-fill.svg';
import RestoreIcon from '@icon/system/regular/arrow-counter-clockwise.svg';
import FolderIcon from '@icon/system/regular/folder-simple.svg';
import { useQueryClient } from '@tanstack/solid-query';
import { Button } from '@ui';
import { For, Show } from 'solid-js';
import { driveKindLabel } from '../drive-view/components/redesign/kind-label';
import { driveItemKind } from '../drive-view/core/drive-items';
import { quewdFileAsEntity } from './imported-media';
import {
  setImportedStar,
  setImportedTrashed,
  useQuewdStarred,
  useQuewdTrash,
} from './imported-shelf';
import { type QuewdItem, toFile } from './model';
import { openQuewdFile } from './open-file';
import { openQuewdFolder } from './sounds-open';

export type ShelfMode = 'starred' | 'trash';

const nameOf = (item: QuewdItem) =>
  typeof item.metadata.name === 'string' ? item.metadata.name : item.quewdId;

/** The imported rows of Starred or Trash that match the search words. */
export function useImportedShelf(mode: ShelfMode, search: () => string) {
  const starred = useQuewdStarred();
  const trash = useQuewdTrash();
  return () => {
    const all = mode === 'starred' ? starred.items() : trash.items();
    const term = search().trim().toLocaleLowerCase();
    return term
      ? all.filter((item) => nameOf(item).toLocaleLowerCase().includes(term))
      : all;
  };
}

/** Starred or Trashed library files and folders, as one list of rows. */
export function ImportedShelfRows(props: {
  mode: ShelfMode;
  items: () => QuewdItem[];
}) {
  const client = useQueryClient();
  return (
    <div data-imported-shelf={props.mode}>
      <Show when={props.mode === 'trash'}>
        <p class="px-4 py-2 text-xs text-ink-muted">
          {t('drive.importedTrashNote')}
        </p>
      </Show>
      <For each={props.items()}>
        {(item) => {
          const folder = () => item.kind === 'folder';
          const file = () => toFile(item);
          const open = () => {
            if (props.mode === 'trash') return;
            if (folder()) openQuewdFolder(item.quewdId);
            else fireAndForget(openQuewdFile(file()), 'quewd-shelf-open');
          };
          return (
            <div
              role="row"
              data-imported-shelf-row={item.quewdId}
              class="group/row flex h-11 min-w-0 items-center gap-3 px-4 text-sm transition-colors hover:bg-hover/60"
              classList={{ 'cursor-pointer': props.mode === 'starred' }}
              onClick={open}
            >
              <span class="flex size-5 shrink-0 items-center justify-center">
                <Show
                  when={!folder()}
                  fallback={
                    <FolderIcon
                      class="size-5 text-ink-muted"
                      aria-hidden="true"
                    />
                  }
                >
                  <EntityRowIcon
                    entity={quewdFileAsEntity(file())}
                    class="size-5 shrink-0"
                  />
                </Show>
              </span>
              <span class="min-w-0 flex-1 truncate font-medium text-ink">
                {nameOf(item)}
              </span>
              <span class="hidden w-28 shrink-0 text-xs text-ink-muted sm:block">
                {folder()
                  ? t('drive.importedFolderKind')
                  : driveKindLabel(driveItemKind(quewdFileAsEntity(file())))}
              </span>
              <Show
                when={props.mode === 'starred'}
                fallback={
                  <Button
                    variant="ghost"
                    size="sm"
                    data-quick="restore"
                    onClick={(event) => {
                      event.stopPropagation();
                      fireAndForget(
                        setImportedTrashed(
                          client,
                          item.quewdId,
                          nameOf(item),
                          false
                        ),
                        'quewd-restore'
                      );
                    }}
                  >
                    <RestoreIcon class="size-3.5" aria-hidden="true" />
                    {t('drive.importedRestore')}
                  </Button>
                }
              >
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('drive.unstar')}
                  data-quick="unstar"
                  onClick={(event) => {
                    event.stopPropagation();
                    fireAndForget(
                      setImportedStar(client, item.quewdId, false),
                      'quewd-unstar'
                    );
                  }}
                >
                  <StarFillIcon
                    class="size-3.5 text-accent"
                    aria-hidden="true"
                  />
                </Button>
              </Show>
            </div>
          );
        }}
      </For>
    </div>
  );
}
