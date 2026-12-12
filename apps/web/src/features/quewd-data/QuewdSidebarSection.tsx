import { ViewSidebar } from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { openExternalUrl } from '@core/util/url';
import ArrowsClockwiseIcon from '@icon/system/regular/arrows-clockwise.svg';
import FileIcon from '@icon/system/regular/file.svg';
import FolderIcon from '@icon/system/regular/folder.svg';
import { createSignal, For, Show } from 'solid-js';
import { quewdFileUrl, syncQuewd } from './api';
import { buildFolderTree, type QuewdFolderNode } from './model';
import { useQuewdItems } from './queries';

async function openFile(id: string) {
  // A fresh signed URL on every open; none is stored.
  const result = await quewdFileUrl(id);
  if (result.isOk()) openExternalUrl(result.value.url);
}

function FolderRow(props: { node: QuewdFolderNode }) {
  const [open, setOpen] = createSignal(false);
  const toggle = () => setOpen((value) => !value);
  return (
    <div class="min-w-0" data-quewd-folder={props.node.id}>
      <ViewSidebar.TreeItem
        label={props.node.name}
        expanded={open()}
        onToggle={toggle}
        onClick={toggle}
      >
        <ViewSidebar.Icon>
          <FolderIcon />
        </ViewSidebar.Icon>
        <span class="truncate">{props.node.name}</span>
      </ViewSidebar.TreeItem>
      <ViewSidebar.Branch open={open()}>
        <For each={props.node.children}>
          {(child) => <FolderRow node={child} />}
        </For>
        <For each={props.node.files}>
          {(file) => (
            <ViewSidebar.Item
              data-quewd-file={file.id}
              onClick={() => fireAndForget(openFile(file.id), 'quewd-assets')}
            >
              <ViewSidebar.Icon>
                <FileIcon />
              </ViewSidebar.Icon>
              <span class="truncate">{file.name}</span>
            </ViewSidebar.Item>
          )}
        </For>
      </ViewSidebar.Branch>
    </div>
  );
}

/**
 * Quewd's Library in the Assets navigation, linked by reference: rows point at
 * quewd.com and files open from a fresh signed URL. A folder row like any
 * other, closed until opened.
 */
export function QuewdSidebarSection() {
  const [open, setOpen] = createSignal(false);
  const toggle = () => setOpen((value) => !value);
  const folders = useQuewdItems('folder');
  const files = useQuewdItems('file');
  const tree = () => buildFolderTree(folders.items(), files.items());

  async function refresh() {
    await syncQuewd();
    folders.retry();
    files.retry();
  }

  return (
    <div class="min-w-0" data-quewd-library="">
      <div class="relative min-w-0">
        <ViewSidebar.TreeItem
          label={t('drive.sidebarQuewd')}
          expanded={open()}
          onToggle={toggle}
          onClick={toggle}
        >
          <ViewSidebar.Icon>
            <FolderIcon />
          </ViewSidebar.Icon>
          <span class="min-w-0 flex-1 truncate pr-6 touch:pr-9">
            {t('drive.sidebarQuewd')}
          </span>
        </ViewSidebar.TreeItem>
        <ViewSidebar.Control
          class="absolute top-1/2 right-[calc(var(--sidebar-action-inset)+1.5rem)] -translate-y-1/2 rounded-md touch:right-[calc(var(--sidebar-action-inset)+2.25rem)]"
          aria-label={t('drive.quewdRefresh')}
          onClick={() => fireAndForget(refresh(), 'quewd-assets')}
        >
          <ArrowsClockwiseIcon class="size-3 touch:size-4" />
        </ViewSidebar.Control>
      </div>
      <ViewSidebar.Branch open={open()}>
        <ViewSidebar.Nav aria-label={t('drive.sidebarQuewd')}>
          <Show
            when={folders.ready()}
            fallback={
              <p role="status" class="px-3 py-1.5 text-xs text-ink-subtle">
                {folders.error()
                  ? t('drive.loadFailed')
                  : t('drive.loadingMore')}
              </p>
            }
          >
            <Show
              when={tree().length > 0}
              fallback={
                <p class="px-3 py-1.5 text-xs text-ink-subtle">
                  {t('drive.quewdEmpty')}
                </p>
              }
            >
              <For each={tree()}>{(node) => <FolderRow node={node} />}</For>
            </Show>
          </Show>
        </ViewSidebar.Nav>
      </ViewSidebar.Branch>
    </div>
  );
}
