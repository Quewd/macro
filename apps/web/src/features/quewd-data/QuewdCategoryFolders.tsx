import { ViewSidebar } from '@app/components/view-shell';
import { deepBranchClass } from '@app/components/view-shell/deep-branch';
import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import ArrowsClockwiseIcon from '@icon/system/regular/arrows-clockwise.svg';
import FolderIcon from '@icon/system/regular/folder.svg';
import { debounce } from '@solid-primitives/scheduled';
import { useQueryClient } from '@tanstack/solid-query';
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  type JSX,
  on,
  Show,
} from 'solid-js';
import { syncQuewd } from './api';
import {
  buildQuewdCategories,
  filterQuewdTree,
  foldersAboveMatches,
  type QuewdFolderNode,
} from './model';
import type { OpenFolders } from './open-folders';
import { useQuewdItems } from './queries';
import { openQuewdFolder } from './sounds-open';

const SEARCH_DELAY_MS = 150;

type FolderRowActions = {
  /** Opens the folder's page; without it, the imported folder's own. */
  onOpen?: (id: string) => void;
  isActive?: (id: string) => boolean;
};

function FolderRow(
  props: {
    node: QuewdFolderNode;
    data: QuewdCategoryData;
    folders: OpenFolders;
    depth: number;
  } & FolderRowActions
) {
  const shown = () => props.data.isOpen(props.folders, props.node.id);
  const hasChildren = () => props.node.children.length > 0;
  return (
    <div class="min-w-0" data-quewd-folder={props.node.id}>
      <ViewSidebar.TreeItem
        active={props.isActive?.(props.node.id) ?? false}
        label={props.node.name}
        expanded={hasChildren() ? shown() : undefined}
        onToggle={() => props.data.toggle(props.folders, props.node.id)}
        onClick={() => (props.onOpen ?? openQuewdFolder)(props.node.id)}
      >
        <ViewSidebar.Icon>
          <FolderIcon />
        </ViewSidebar.Icon>
        <span class="truncate">{props.node.name}</span>
      </ViewSidebar.TreeItem>
      <Show when={hasChildren()}>
        {/* A closed branch builds none of its rows. */}
        <ViewSidebar.Branch open={shown()} class={deepBranchClass(props.depth)}>
          <For each={props.node.children}>
            {(child) => (
              <FolderRow
                node={child}
                data={props.data}
                folders={props.folders}
                depth={props.depth + 1}
                onOpen={props.onOpen}
                isActive={props.isActive}
              />
            )}
          </For>
        </ViewSidebar.Branch>
      </Show>
    </div>
  );
}

/**
 * The folders imported from quewd.com, sorted into the Assets categories the
 * way V2's own folders are: a client folder sits directly inside the imported
 * "Clients" folder, every other top-level folder is a project. Linked by
 * reference: rows point at quewd.com and files open from a fresh signed URL.
 * Only folders are listed, as in Google Drive: files show in the main area, and
 * the sidebar never loads the file list for them.
 * Showing a folder here makes no task; tasks belong to folders made, uploaded
 * or moved in V2.
 */
export function useQuewdCategories(typed: () => string) {
  // The whole folder list is read for each search, so not for every key.
  const [query, setQuery] = createSignal(typed());
  const search = debounce(setQuery, SEARCH_DELAY_MS);
  createEffect(
    on(
      typed,
      (text) => {
        search.clear();
        if (text.trim()) search(text);
        else setQuery('');
      },
      { defer: true }
    )
  );
  const folders = useQuewdItems('folder');
  const split = createMemo(() => buildQuewdCategories(folders.items(), []));
  /** The folders the search opens, to show what it found inside them. */
  const openedBySearch = createMemo(() =>
    foldersAboveMatches([...split().clients, ...split().projects], query())
  );
  const closedInSearch = createMemo(() => {
    query();
    return createSignal<ReadonlySet<string>>(new Set());
  });
  const queryClient = useQueryClient();
  return {
    clients: createMemo(() => filterQuewdTree(split().clients, query())),
    projects: createMemo(() => filterQuewdTree(split().projects, query())),
    /** Open by hand, on the way to the open folder, or by the search. */
    isOpen: (open: OpenFolders, id: string) =>
      openedBySearch().has(id)
        ? !closedInSearch()[0]().has(id)
        : open.isOpen(id),
    /** Closing a branch the search opened lasts as long as that search. */
    toggle(open: OpenFolders, id: string) {
      if (!openedBySearch().has(id)) return open.toggle(id);
      closedInSearch()[1]((closed) => {
        const next = new Set(closed);
        if (!next.delete(id)) next.add(id);
        return next;
      });
    },
    ready: folders.ready,
    error: folders.error,
    async refresh() {
      await syncQuewd();
      await queryClient.invalidateQueries({ queryKey: ['quewd', 'items'] });
    },
  };
}

export type QuewdCategoryData = ReturnType<typeof useQuewdCategories>;

/** Imported rows of one category, below the V2 folders of that category. */
export function QuewdCategoryRows(
  props: {
    category: 'clients' | 'projects';
    data: QuewdCategoryData;
    folders: OpenFolders;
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
            folders={props.folders}
            depth={0}
            onOpen={props.onOpen}
            isActive={props.isActive}
          />
        )}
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
