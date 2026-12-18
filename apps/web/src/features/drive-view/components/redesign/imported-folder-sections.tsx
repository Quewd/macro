import {
  createPaged,
  ImportedLoadNote,
  PagedFooter,
  QuewdFileCard,
  QuewdFileRow,
  QuewdFolderCard,
  QuewdFolderRow,
} from '@app/features/quewd-data/imported-files';
import { setImportedOrder } from '@app/features/quewd-data/imported-selection';
import { t } from '@app/lib/i18n';
import { createEffect, For, Show } from 'solid-js';
import type { DriveViewMode } from '../../core/drive-view-mode';
import type { ImportedContents } from '../../views/shared/use-imported-folders';

/**
 * The imported half of a V2 folder, after its own folders and files and in the
 * same form: cards in Grid, rows in List.
 */
export function ImportedFolderSections(props: {
  imported: ImportedContents;
  mode: DriveViewMode;
}) {
  const children = () => props.imported.contents()?.children ?? [];
  const paged = createPaged(
    () => props.imported.contents()?.files ?? [],
    () => props.imported.contents()?.subject
  );
  createEffect(() =>
    setImportedOrder([
      ...children().map((node) => node.id),
      ...paged.shown().map((file) => file.id),
    ])
  );
  return (
    <Show when={props.imported.present()}>
      <div data-imported-folder-sections="">
        <Show
          when={props.mode === 'grid'}
          fallback={
            <>
              <For each={children()}>
                {(node) => (
                  <QuewdFolderRow
                    id={node.id}
                    name={node.name}
                    onOpen={props.imported.open}
                    layout="owned"
                  />
                )}
              </For>
              <For each={paged.shown()}>
                {(file) => (
                  <QuewdFileRow
                    file={file}
                    siblings={paged.shown()}
                    layout="owned"
                  />
                )}
              </For>
            </>
          }
        >
          <Show when={children().length > 0}>
            <div class="mb-6 grid grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))] gap-2.5">
              <For each={children()}>
                {(node) => (
                  <QuewdFolderCard
                    id={node.id}
                    name={node.name}
                    onOpen={props.imported.open}
                  />
                )}
              </For>
            </div>
          </Show>
          <Show when={paged.shown().length > 0}>
            <div class="grid grid-cols-[repeat(auto-fill,minmax(min(216px,100%),1fr))] gap-3">
              <For each={paged.shown()}>
                {(file) => (
                  <QuewdFileCard file={file} siblings={paged.shown()} />
                )}
              </For>
            </div>
          </Show>
        </Show>
        <PagedFooter section={t('drive.filesSection')} paged={paged} />
        <Show when={props.imported.loading() || props.imported.failed()}>
          <ImportedLoadNote
            ready={false}
            error={props.imported.failed()}
            retry={props.imported.retry}
          />
        </Show>
      </div>
    </Show>
  );
}
