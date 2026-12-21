import {
  QuewdFileRow,
  QuewdFolderRow,
} from '@app/features/quewd-data/imported-files';
import { compareNames, toFile } from '@app/features/quewd-data/model';
import { QuewdClientTasks } from '@app/features/quewd-data/QuewdClientTasks';
import { useQuewdFiles, useQuewdItems } from '@app/features/quewd-data/queries';
import { t } from '@app/lib/i18n';
import { useSplitLayout } from '@components/app/split-layout/layout';
import { useSplitDisplayName } from '@components/app/split-layout/layoutUtils';
import { SplitPanel } from '@components/app/split-panel';
import { toast } from '@core/component/Toast/Toast';
import { getWebOrigin } from '@core/util/webOrigin';
import { useQuery, useQueryClient } from '@tanstack/solid-query';
import { Button, Tabs } from '@ui';
import { ConfirmDialog } from '@ui/components/ConfirmDialog';
import { EmptyStatePanel } from '@ui/components/EmptyStatePanel';
import { createMemo, createSignal, For, Match, Show, Switch } from 'solid-js';
import { assetsFolderContent } from '../client-navigation';
import {
  type Client,
  childFolders,
  clientFolderId,
  clientProjects,
  findClient,
  portalUrl,
  projectsWithFolders,
} from '../core/clients-model';
import {
  makePortalLink,
  portalStatusOptions,
  turnOffPortalLink,
} from '../queries/portal';

type ClientTab = 'projects' | 'files' | 'tasks';

/** The private link a client opens: make, replace, copy, turn off. */
function PortalPanel(props: {
  client: Client;
  /** `undefined` while Assets is still loading. */
  hasFolder: boolean | undefined;
}) {
  const client = useQueryClient();
  const status = useQuery(() => portalStatusOptions(props.client.id));
  // The token is shown only right after it is made: the server keeps a hash.
  const [fresh, setFresh] = createSignal<string>();
  const [busy, setBusy] = createSignal(false);
  const [asking, setAsking] = createSignal<'new' | 'off'>();
  const refresh = () =>
    client.invalidateQueries({ queryKey: ['quewd', 'portal-link'] });
  const make = async () => {
    setBusy(true);
    const made = await makePortalLink(props.client.id);
    setBusy(false);
    setAsking(undefined);
    if (made.isErr()) {
      const clash = made.error.some((e) => e.code === 'CONFLICT');
      if (!clash) return toast.failure(t('clients.portalFailed'));
      return toast.failure(
        props.hasFolder
          ? t('clients.portalShared', { name: props.client.name })
          : t('clients.portalNoFolder', { name: props.client.name })
      );
    }
    setFresh(portalUrl(getWebOrigin(), made.value.token));
    await refresh();
  };
  const off = async () => {
    setBusy(true);
    const done = await turnOffPortalLink(props.client.id);
    setBusy(false);
    setAsking(undefined);
    if (done.isErr()) return toast.failure(t('clients.portalFailed'));
    setFresh(undefined);
    await refresh();
  };
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t('clients.portalCopied'));
    } catch {
      toast.failure(t('clients.portalCopyFailed'));
    }
  };
  const live = () => status.data?.live === true;
  const since = () => {
    const at = status.data?.createdAt;
    return at ? new Date(at * 1000).toLocaleDateString() : '';
  };
  return (
    <section
      class="flex flex-col gap-3 rounded-2xl border border-edge-muted bg-panel p-5"
      data-testid="client-portal"
    >
      <h2 class="font-semibold text-base text-ink">{t('clients.portal')}</h2>
      <p class="text-ink-muted text-sm">
        {live()
          ? t('clients.portalOn', { date: since() })
          : t('clients.portalOff')}
      </p>
      <Show when={live() && status.data?.folderPath}>
        {(path) => (
          <p class="text-ink-muted text-sm" data-testid="portal-folder">
            {t('clients.portalShows', { path: path() })}
          </p>
        )}
      </Show>
      <Show when={!live() && props.hasFolder === false}>
        <p class="text-ink-muted text-sm" data-testid="portal-no-folder">
          {t('clients.portalNoFolder', { name: props.client.name })}
        </p>
      </Show>
      <Show when={fresh()}>
        {(url) => (
          <div class="flex flex-wrap items-center gap-2">
            <code
              class="min-w-0 flex-1 truncate rounded-md border border-edge bg-page px-3 py-2 text-ink text-sm"
              data-testid="portal-url"
            >
              {url()}
            </code>
            <Button variant="secondary" size="sm" onClick={() => copy(url())}>
              {t('clients.portalCopy')}
            </Button>
          </div>
        )}
      </Show>
      <div class="flex flex-wrap gap-2">
        <Button
          variant="primary"
          size="sm"
          disabled={
            busy() || status.isPending || (!live() && props.hasFolder !== true)
          }
          onClick={() => (live() ? setAsking('new') : make())}
          data-testid="portal-make"
        >
          {live() ? t('clients.portalNew') : t('clients.portalMake')}
        </Button>
        <Show when={live()}>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy()}
            onClick={() => setAsking('off')}
            data-testid="portal-off"
          >
            {t('clients.portalOffAction')}
          </Button>
        </Show>
      </div>
      <ConfirmDialog
        open={asking() !== undefined}
        onOpenChange={(open) => !open && setAsking(undefined)}
        title={
          asking() === 'off'
            ? t('clients.portalOffTitle')
            : t('clients.portalNewTitle')
        }
        body={t('clients.portalConfirmBody', { name: props.client.name })}
        confirmLabel={
          asking() === 'off'
            ? t('clients.portalOffAction')
            : t('clients.portalNew')
        }
        tone="danger"
        pending={busy()}
        onConfirm={() => (asking() === 'off' ? off() : make())}
      />
    </section>
  );
}

function ClientBody(props: { client: Client }) {
  const layout = useSplitLayout();
  const projects = useQuewdItems('project');
  const folders = useQuewdItems('folder');
  const [tab, setTab] = createSignal<ClientTab>('projects');
  const folderId = createMemo(() =>
    folders.ready() ? clientFolderId(props.client, folders.items()) : undefined
  );
  const subfolders = createMemo(() => {
    const id = folderId();
    return id ? childFolders(id, folders.items()) : [];
  });
  const rows = createMemo(() =>
    projectsWithFolders(
      projects.ready() ? clientProjects(projects.items(), props.client.id) : [],
      subfolders()
    )
  );
  const files = useQuewdFiles(() => {
    const id = folderId();
    return id ? { folderId: id } : undefined;
  });
  const shownFiles = createMemo(() =>
    files.items().map(toFile).sort(compareNames)
  );
  const openFolder = (id: string) =>
    layout.openWithSplit(assetsFolderContent(id));
  return (
    <div class="flex flex-col gap-5">
      <Tabs
        aria-label={t('clients.title')}
        touch="pill"
        value={tab()}
        onChange={setTab}
        options={[
          { value: 'projects', label: t('clients.tabProjects') },
          { value: 'files', label: t('clients.tabFiles') },
          { value: 'tasks', label: t('clients.tabTasks') },
        ]}
      />
      <Switch>
        <Match when={tab() === 'projects'}>
          <Show
            when={rows().length > 0}
            fallback={
              <p class="text-ink-muted text-sm">{t('clients.noProjects')}</p>
            }
          >
            <ul class="flex flex-col divide-y divide-edge-muted rounded-xl border border-edge-muted bg-panel">
              <For each={rows()}>
                {(row) => (
                  <li
                    class="flex items-center gap-3 px-4 py-3"
                    data-testid="client-project"
                  >
                    <span class="min-w-0 flex-1 truncate text-ink text-sm">
                      {row.name}
                    </span>
                    <Show when={row.folderId}>
                      {(id) => (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openFolder(id())}
                        >
                          {t('clients.openInAssets')}
                        </Button>
                      )}
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Match>
        <Match when={tab() === 'files'}>
          <Show
            when={folderId()}
            fallback={
              <p class="text-ink-muted text-sm">
                {t('clients.noFolder', { name: props.client.name })}
              </p>
            }
          >
            {(id) => (
              <div class="flex flex-col gap-3">
                <div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openFolder(id())}
                  >
                    {t('clients.openInAssets')}
                  </Button>
                </div>
                <div data-testid="client-files">
                  <For each={subfolders()}>
                    {(folder) => (
                      <QuewdFolderRow
                        id={folder.id}
                        name={folder.name}
                        onOpen={openFolder}
                        layout="owned"
                      />
                    )}
                  </For>
                  <For each={shownFiles()}>
                    {(file) => (
                      <QuewdFileRow
                        file={file}
                        siblings={shownFiles()}
                        layout="owned"
                      />
                    )}
                  </For>
                </div>
                <Show
                  when={
                    files.ready() &&
                    shownFiles().length === 0 &&
                    subfolders().length === 0
                  }
                >
                  <p class="text-ink-muted text-sm">{t('clients.noFiles')}</p>
                </Show>
              </div>
            )}
          </Show>
        </Match>
        <Match when={tab() === 'tasks'}>
          <div class="min-h-64 rounded-xl border border-edge-muted bg-panel">
            <QuewdClientTasks client={props.client} />
          </div>
        </Match>
      </Switch>
      <PortalPanel
        client={props.client}
        hasFolder={folders.ready() ? folderId() !== undefined : undefined}
      />
    </div>
  );
}

/** /app/clients/:brandId: one client's projects, files, tasks and portal. */
export function ClientPage(props: { brandId: string }) {
  const brands = useQuewdItems('brand');
  const client = createMemo(() =>
    brands.ready() ? findClient(brands.items(), props.brandId) : undefined
  );
  useSplitDisplayName(() => client()?.name ?? t('clients.title'));
  return (
    <SplitPanel.Root>
      <SplitPanel.Body>
        <div
          class="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 touch:pt-(--mobile-content-inset-top)"
          data-testid="client-page"
        >
          <Switch>
            <Match when={brands.error()}>
              <div role="alert" class="flex flex-col items-start gap-3">
                <p class="text-ink-muted text-sm">{t('clients.loadFailed')}</p>
                <Button variant="secondary" onClick={() => brands.retry()}>
                  {t('clients.retry')}
                </Button>
              </div>
            </Match>
            <Match when={!brands.ready()}>
              <div class="skeleton-shimmer h-8 w-48 rounded-md bg-skeleton" />
            </Match>
            <Match when={!client()}>
              <EmptyStatePanel title={t('clients.notFound')} />
            </Match>
            <Match when={client()}>
              {(c) => (
                <>
                  <h1 class="flex items-center gap-2 font-semibold text-ink text-xl">
                    <span class="size-2.5 shrink-0 rounded-full bg-accent" />
                    {c().name}
                  </h1>
                  <ClientBody client={c()} />
                </>
              )}
            </Match>
          </Switch>
        </div>
      </SplitPanel.Body>
    </SplitPanel.Root>
  );
}
