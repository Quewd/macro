import { ViewSidebar } from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { openExternalUrl } from '@core/util/url';
import ArrowsClockwiseIcon from '@icon/system/regular/arrows-clockwise.svg';
import FileIcon from '@icon/system/regular/file.svg';
import FolderIcon from '@icon/system/regular/folder.svg';
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import { quewdFileUrl, syncQuewd } from './api';
import {
  buildFolderTree,
  filterQuewdTree,
  type QuewdFile,
  type QuewdFolderNode,
  splitQuewdCategories,
} from './model';
import { useQuewdItems } from './queries';

async function openFile(id: string) {
  // A fresh signed URL on every open; none is stored.
  const result = await quewdFileUrl(id);
  if (result.isOk()) openExternalUrl(result.value.url);
}

function FileRow(props: { file: QuewdFile }) {
  return (
    <ViewSidebar.Item
      data-quewd-file={props.file.id}
      onClick={() => fireAndForget(openFile(props.file.id), 'quewd-assets')}
    >
      <ViewSidebar.Icon>
        <FileIcon />
      </ViewSidebar.Icon>
      <span class="truncate">{props.file.name}</span>
    </ViewSidebar.Item>
  );
}

function FolderRow(props: { node: QuewdFolderNode; forceOpen: boolean }) {
  const [open, setOpen] = createSignal(false);
  const toggle = () => setOpen((value) => !value);
  const shown = () => open() || props.forceOpen;
  // A folder's rows are built the first time it opens, not with the list: the
  // library has thousands of folders.
  const built = createMemo<boolean>((was) => was || shown(), false);
  return (
    <div class="min-w-0" data-quewd-folder={props.node.id}>
      <ViewSidebar.TreeItem
        label={props.node.name}
        expanded={shown()}
        onToggle={toggle}
        onClick={toggle}
      >
        <ViewSidebar.Icon>
          <FolderIcon />
        </ViewSidebar.Icon>
        <span class="truncate">{props.node.name}</span>
      </ViewSidebar.TreeItem>
      <ViewSidebar.Branch open={shown()}>
        <Show when={built()}>
          <For each={props.node.children}>
            {(child) => <FolderRow node={child} forceOpen={props.forceOpen} />}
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
    splitQuewdCategories(buildFolderTree(folders.items(), files.items()))
  );
  const searching = () => Boolean(query().trim());
  return {
    clients: createMemo(() => filterQuewdTree(split().clients, query())),
    clientFiles: createMemo(() =>
      searching()
        ? split().clientFiles.filter((f) =>
            f.name.toLowerCase().includes(query().trim().toLowerCase())
          )
        : split().clientFiles
    ),
    projects: createMemo(() => filterQuewdTree(split().projects, query())),
    searching,
    ready: folders.ready,
    error: folders.error,
    async refresh() {
      await syncQuewd();
      folders.retry();
      files.retry();
    },
  };
}

export type QuewdCategoryData = ReturnType<typeof useQuewdCategories>;

/** Imported rows of one category, below the V2 folders of that category. */
export function QuewdCategoryRows(props: {
  category: 'clients' | 'projects';
  data: QuewdCategoryData;
}) {
  const nodes = () => props.data[props.category]();
  return (
    <div class="min-w-0" data-quewd-category={props.category}>
      <For each={nodes()}>
        {(node) => <FolderRow node={node} forceOpen={props.data.searching()} />}
      </For>
      <Show when={props.category === 'clients'}>
        <For each={props.data.clientFiles()}>
          {(file) => <FileRow file={file} />}
        </For>
      </Show>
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
