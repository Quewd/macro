import { usePageTitle } from '@app/features/public-site/page-title';
import { PublicSitePage } from '@app/features/public-site/public-site-page';
import { t } from '@app/lib/i18n';
import FileIcon from '@phosphor/file.svg';
import { useNavigate } from '@solidjs/router';
import { Button, Tabs } from '@ui';
import { EmptyStatePanel } from '@ui/components/EmptyStatePanel';
import { cn } from '@ui/utils/classname';
import {
  createMemo,
  createResource,
  createSignal,
  For,
  Match,
  Show,
  Suspense,
  Switch,
} from 'solid-js';
import {
  filterPortal,
  type PortalFile,
  type PortalFilter,
  type PortalView,
  portalCounts,
} from '../core/clients-model';
import { openPortalFile, readPortal } from '../queries/portal';

function StatusBadge(props: { status: PortalFile['status'] }) {
  return (
    <span
      class={cn(
        'shrink-0 rounded-full px-2 py-0.5 text-xs',
        props.status === 'approved'
          ? 'bg-accent/15 text-accent'
          : 'bg-edge-muted text-ink-muted'
      )}
      data-testid="portal-status"
    >
      {props.status === 'approved'
        ? t('clients.status_approved')
        : t('clients.status_toReview')}
    </span>
  );
}

function FileList(props: { token: string; files: PortalFile[] }) {
  const navigate = useNavigate();
  const [opening, setOpening] = createSignal<string>();
  const [failed, setFailed] = createSignal(false);
  const open = async (file: PortalFile) => {
    setOpening(file.id);
    setFailed(false);
    const review = await openPortalFile(props.token, file.id);
    setOpening(undefined);
    if (review.isErr()) return setFailed(true);
    navigate(`/share/${encodeURIComponent(review.value.token)}`);
  };
  return (
    <>
      <ul class="flex flex-col divide-y divide-edge-muted rounded-lg border border-edge-muted">
        <For each={props.files}>
          {(file) => (
            <li
              class="flex items-center gap-3 px-3 py-2"
              data-testid="portal-file"
            >
              <FileIcon class="size-4 shrink-0 text-ink-muted" />
              <span class="min-w-0 flex-1 truncate text-ink text-sm">
                {file.name}
              </span>
              <StatusBadge status={file.status} />
              <Button
                variant="secondary"
                size="sm"
                disabled={opening() !== undefined}
                onClick={() => open(file)}
              >
                {t('clients.portalOpen')}
              </Button>
            </li>
          )}
        </For>
      </ul>
      <Show when={failed()}>
        <p role="alert" class="text-ink-muted text-sm">
          {t('clients.portalOpenFailed')}
        </p>
      </Show>
    </>
  );
}

function PortalContent(props: { view: PortalView; token: string }) {
  usePageTitle(() => props.view.client);
  const [filter, setFilter] = createSignal<PortalFilter>('all');
  const counts = createMemo(() => portalCounts(props.view));
  const shown = createMemo(() => filterPortal(props.view, filter()));
  const empty = () =>
    shown().projects.length === 0 && shown().files.length === 0;
  return (
    <div class="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pt-6 pb-16 touch:px-(--mobile-chrome-gutter) @4xl:px-8 @4xl:pt-10">
      <div class="flex flex-col gap-1">
        <span class="text-ink-muted text-sm">{t('clients.portalTitle')}</span>
        <h1 class="font-semibold text-2xl text-ink" data-testid="portal-client">
          {props.view.client}
        </h1>
      </div>
      <Tabs
        aria-label={t('clients.portalTitle')}
        touch="pill"
        value={filter()}
        onChange={setFilter}
        options={[
          { value: 'all', label: t('clients.filterAll'), count: counts().all },
          {
            value: 'toReview',
            label: t('clients.status_toReview'),
            count: counts().toReview,
          },
          {
            value: 'approved',
            label: t('clients.status_approved'),
            count: counts().approved,
          },
        ]}
      />
      <Show when={empty()}>
        <p class="text-ink-muted text-sm">{t('clients.portalEmpty')}</p>
      </Show>
      <For each={shown().projects}>
        {(project) => (
          <section class="flex flex-col gap-2" data-testid="portal-project">
            <h2 class="font-semibold text-ink text-lg">{project.name}</h2>
            <Show
              when={project.files.length > 0}
              fallback={
                <p class="text-ink-muted text-sm">{t('clients.portalEmpty')}</p>
              }
            >
              <FileList token={props.token} files={project.files} />
            </Show>
          </section>
        )}
      </For>
      <Show when={shown().files.length > 0}>
        <section class="flex flex-col gap-2">
          <h2 class="font-semibold text-ink text-lg">
            {t('clients.portalLoose')}
          </h2>
          <FileList token={props.token} files={shown().files} />
        </section>
      </Show>
      <Show when={props.view.truncated}>
        <p class="text-ink-muted text-sm">
          {t('clients.portalMore', { count: counts().all })}
        </p>
      </Show>
    </div>
  );
}

/** quewd.com/portal/<token>: a client's own projects and files, signed out. */
export function PortalPage(props: { token: string }) {
  // `gone` only when the server says the link does not exist (404); any other
  // failure is a load error the client can retry.
  const [portal, { refetch }] = createResource(
    () => props.token,
    async (token) => {
      const result = await readPortal(token);
      if (result.isOk()) return { view: result.value } as const;
      const gone = result.error.some((e) => e.code === 'NOT_FOUND');
      return { failed: gone ? ('gone' as const) : ('error' as const) };
    }
  );
  const view = () => {
    const got = portal();
    return got && 'view' in got ? got.view : undefined;
  };
  const failed = () => {
    const got = portal();
    return got && 'failed' in got ? got.failed : undefined;
  };
  return (
    <PublicSitePage testId="public-portal">
      <Suspense
        fallback={
          <div class="px-4 py-20 text-center text-ink-muted text-sm">
            {t('publicSite.loading')}
          </div>
        }
      >
        <Switch>
          <Match when={view()}>
            {(shown) => <PortalContent view={shown()} token={props.token} />}
          </Match>
          <Match when={failed() === 'gone'}>
            <div class="px-4 py-20" data-testid="portal-gone">
              <EmptyStatePanel
                centered
                title={t('clients.portalGone')}
                description={t('clients.portalGoneBody')}
              />
            </div>
          </Match>
          <Match when={failed() === 'error'}>
            <div
              class="flex flex-col items-center gap-3 px-4 py-20"
              data-testid="portal-error"
            >
              <p class="text-ink-muted text-sm">
                {t('clients.portalLoadFailed')}
              </p>
              <Button variant="secondary" size="sm" onClick={() => refetch()}>
                {t('clients.retry')}
              </Button>
            </div>
          </Match>
        </Switch>
      </Suspense>
    </PublicSitePage>
  );
}
