import { ViewSidebar } from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import ArrowsClockwiseIcon from '@icon/system/regular/arrows-clockwise.svg';
import FileIcon from '@icon/system/regular/file.svg';
import FolderIcon from '@icon/system/regular/folder.svg';
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import { syncQuewd } from './api';
import { openQuewdFile } from './imported-files';
import {
  buildQuewdCategories,
  filterQuewdTree,
  type QuewdFile,
  type QuewdFolderNode,
} from './model';
import { useQuewdItems } from './queries';
import { openQuewdFolder } from './sounds-open';

function matchingFiles(files: QuewdFile[], query: string) {
  const needle = query.trim().toLowerCase();
  return needle
    ? files.filter((f) => f.name.toLowerCase().includes(needle))
    : files;
}

function FileRow(props: { file: QuewdFile }) {
  return (
    <ViewSidebar.Item
      data-quewd-file={props.file.id}
      onClick={() =>
        fireAndForget(openQuewdFile(props.file.id), 'quewd-assets')
      }
    >
      <ViewSidebar.Icon>
        <FileIcon />
      </ViewSidebar.Icon>
      <span class="truncate">{props.file.name}</span>
    </ViewSidebar.Item>
  );
}

type FolderRowActions = {
  /** Opens the folder's page; without it, the imported folder's own. */
  onOpen?: (id: string) => void;
  isActive?: (id: string) => boolean;
};

function FolderRow(
  props: { node: QuewdFolderNode; data: QuewdCategoryData } & FolderRowActions
) {
  // Open state lives with the folder's id, not the row: a search builds new
  // node objects, and a folder opened by hand must stay open after it.
  const open = () => props.data.isOpen(props.node.id);
  const toggle = () => props.data.toggleOpen(props.node.id);
  const shown = () => open() || props.data.searching();
  // A folder's rows are built the first time it opens, not with the list: the
  // library has thousands of folders.
  const built = createMemo<boolean>((was) => was || shown(), false);
  return (
    <div class="min-w-0" data-quewd-folder={props.node.id}>
      <ViewSidebar.TreeItem
        active={props.isActive?.(props.node.id) ?? false}
        label={props.node.name}
        expanded={shown()}
        onToggle={toggle}
        onClick={() => {
          // The sidebar still expands; the folder's contents also open in the main area.
          toggle();
          (props.onOpen ?? openQuewdFolder)(props.node.id);
        }}
      >
        <ViewSidebar.Icon>
          <FolderIcon />
        </ViewSidebar.Icon>
        <span class="truncate">{props.node.name}</span>
      </ViewSidebar.TreeItem>
      <ViewSidebar.Branch open={shown()}>
        <Show when={built()}>
          <For each={props.node.children}>
            {(child) => (
              <FolderRow
                node={child}
                data={props.data}
                onOpen={props.onOpen}
                isActive={props.isActive}
              />
            )}
          </For>
          <For each={props.node.files}>{(file) => <FileRow file={file} />}</For>
        </Show>
      </ViewSidebar.Branch>
    </div>
  );
}

/**
 * The folders imported from quewd.com, sorted into the Assets categories the
 * way V2's own folders are: a client folder sits directly inside the imported
 * "Clients" folder, every other top-level folder is a project. Linked by
 * reference: rows point at quewd.com and files open from a fresh signed URL.
 * Showing a folder here makes no task; tasks belong to folders made, uploaded
 * or moved in V2.
 */
export function useQuewdCategories(query: () => string) {
  const folders = useQuewdItems('folder');
  const files = useQuewdItems('file');
  const split = createMemo(() =>
    buildQuewdCategories(folders.items(), files.items())
  );
  const searching = () => Boolean(query().trim());
  const [opened, setOpened] = createSignal<ReadonlySet<string>>(new Set());
  return {
    isOpen: (id: string) => opened().has(id),
    toggleOpen: (id: string) =>
      setOpened((prev) => {
        const next = new Set(prev);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    clients: createMemo(() => filterQuewdTree(split().clients, query())),
    clientFiles: createMemo(() => matchingFiles(split().clientFiles, query())),
    projectFiles: createMemo(() =>
      matchingFiles(split().projectFiles, query())
    ),
    projects: createMemo(() => filterQuewdTree(split().projects, query())),
    searching,
    ready: folders.ready,
    // Either list failing leaves the sidebar short; say so.
    error: () => folders.error() || files.error(),
    async refresh() {
      await syncQuewd();
      folders.retry();
      files.retry();
    },
  };
}

export type QuewdCategoryData = ReturnType<typeof useQuewdCategories>;

/** Imported rows of one category, below the V2 folders of that category. */
export function QuewdCategoryRows(
  props: {
    category: 'clients' | 'projects';
    data: QuewdCategoryData;
  } & FolderRowActions
) {
  const nodes = () => props.data[props.category]();
  return (
    <div class="min-w-0" data-quewd-category={props.category}>
      <For each={nodes()}>
        {(node) => (
          <FolderRow
            node={node}
            data={props.data}
            onOpen={props.onOpen}
            isActive={props.isActive}
          />
        )}
      </For>
      <For
        each={
          props.category === 'clients'
            ? props.data.clientFiles()
            : props.data.projectFiles()
        }
      >
        {(file) => <FileRow file={file} />}
      </For>
    </div>
  );
}

/** Reads quewd.com again; sits at the foot of Projects. */
export function QuewdRefreshRow(props: {
  data: QuewdCategoryData;
}): JSX.Element {
  return (
    <Show when={props.data.ready() || props.data.error()}>
      <Show when={props.data.error()}>
        <p role="status" class="px-3 py-1.5 text-xs text-ink-subtle">
          {t('drive.loadFailed')}
        </p>
      </Show>
      <ViewSidebar.Item
        data-quewd-refresh=""
        onClick={() => fireAndForget(props.data.refresh(), 'quewd-assets')}
      >
        <ViewSidebar.Icon>
          <ArrowsClockwiseIcon />
        </ViewSidebar.Icon>
        <span class="truncate">{t('drive.quewdRefresh')}</span>
      </ViewSidebar.Item>
    </Show>
  );
}
