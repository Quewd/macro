import { isNativeStore } from '@core/mobile/isNativeStore';
import { fireAndForget } from '@core/util/fireAndForget';
import SearchIcon from '@icon/system/regular/magnifying-glass.svg';
import { createEffect, createSignal, For, Show } from 'solid-js';
import { ContinueButton, SkipButton } from '../components/controls';
import { ToolTile } from '../components/tool-tile';
import { type Tool, useOnboardingContext } from '../context/onboarding-context';
import {
  readPendingConnectors,
  savePendingConnectors,
} from '../primitives/flow-storage';
import { onboardingToolOffer, orderOnboardingTools } from '../primitives/tools';

/**
 * How long a tile shows its spinner. A hosted sign-in can sit in another tab
 * or the system browser for minutes; it still counts once polling sees it,
 * so the step never waits on it.
 */
export const CONNECT_SPINNER_MS = 20_000;
/**
 * How long a sign-in that never reported back keeps its tile from opening
 * another one. Polling still counts a late connection.
 */
export const CONNECT_REOPEN_MS = 120_000;

/** Uses the same searchable, paginated catalog and hosted connection flow as Settings. */
export function ToolsStep(props: {
  onContinue: () => void;
  /** Leave without connecting anything; Continue stays the main action. */
  onSkip?: () => void;
}) {
  const context = useOnboardingContext();
  const catalog = context.createToolCatalog();
  const connected = context.createConnectedTools({ poll: true });
  const availability = context.createToolAvailability();
  // A tool the person holds but turned off switches back on without any
  // provider, so it stays offered whatever the deployment has set up.
  const offer = (slug: string) =>
    connected.state(slug) === 'disabled'
      ? 'offered'
      : onboardingToolOffer(slug, availability());
  // The hosted catalog only has entries this deployment can connect.
  const appsOffered = () => {
    const read = availability();
    return read.t === 'ready' && read.value.apps;
  };
  // The store apps show only what can be connected today: no "coming soon".
  const entries = () =>
    orderOnboardingTools(catalog.entries()).filter(
      (tool) => !isNativeStore() || offer(tool.slug) !== 'comingSoon'
    );
  const [busy, setBusy] = createSignal<string>();
  // Hosted OAuth finishes out of band, so a connection counts once polling
  // reports a tool this step started connecting. Kept in session storage
  // because GitHub's web OAuth reloads the page before its link lands.
  const [pending, setPending] = createSignal(readPendingConnectors());
  createEffect(() => savePendingConnectors(pending()));
  createEffect(() => {
    const landed = [...pending()].filter(
      (slug) => connected.state(slug) === 'connected'
    );
    if (landed.length === 0) return;
    for (const slug of landed)
      context.track('onboarding_v4_connector_connected', { connector: slug });
    setPending((set) => new Set([...set].filter((s) => !landed.includes(s))));
  });

  // Sign-ins still open, by when they started: the spinner stops after
  // CONNECT_SPINNER_MS, but a second sign-in must not open beside the first.
  const open = new Map<string, number>();
  const stillOpen = (slug: string) => {
    const started = open.get(slug);
    return started !== undefined && Date.now() - started < CONNECT_REOPEN_MS;
  };

  const connect = async (tool: Tool) => {
    if (
      busy() ||
      stillOpen(tool.slug) ||
      offer(tool.slug) !== 'offered' ||
      !['available', 'disabled'].includes(connected.state(tool.slug))
    )
      return;
    setBusy(tool.slug);
    setPending((set) => new Set(set).add(tool.slug));
    const started = Date.now();
    open.set(tool.slug, started);
    const signIn = context.connectTool(tool).finally(() => {
      if (open.get(tool.slug) === started) open.delete(tool.slug);
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        signIn,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, CONNECT_SPINNER_MS);
        }),
      ]);
    } finally {
      clearTimeout(timer);
      setBusy((current) => (current === tool.slug ? undefined : current));
    }
  };

  return (
    <div class="flex flex-col gap-7">
      <Show when={appsOffered()}>
        <label class="flex items-center gap-3 rounded-full border border-edge bg-input px-5 py-4 shadow-sm focus-within:ring-1 focus-within:ring-ink/30">
          <SearchIcon aria-hidden="true" class="size-5 shrink-0 text-ink/35" />
          <input
            type="search"
            aria-label="Search integrations and MCPs"
            placeholder="Search integrations and MCPs"
            value={catalog.search()}
            onInput={(event) => catalog.setSearch(event.currentTarget.value)}
            class="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-placeholder"
          />
        </label>
      </Show>
      <div role="region" aria-label="Available integrations" class="px-1 py-1">
        <div class="grid grid-cols-3 gap-x-2 gap-y-5 sm:grid-cols-4">
          <For each={entries()}>
            {(tool) => (
              <ToolTile
                tool={tool}
                busy={busy() === tool.slug}
                disabled={
                  busy() !== undefined ||
                  offer(tool.slug) === 'checking' ||
                  ['loading', 'error'].includes(connected.state(tool.slug))
                }
                comingSoon={offer(tool.slug) === 'comingSoon'}
                state={connected.state(tool.slug)}
                onConnect={() => fireAndForget(connect(tool), 'onboarding')}
              />
            )}
          </For>
        </div>
        <Show
          when={entries().some(
            (tool) => connected.state(tool.slug) === 'error'
          )}
        >
          <p role="alert" class="py-4 text-center text-sm text-ink-muted">
            Couldn't check some connections.{' '}
            <button type="button" class="underline" onClick={connected.retry}>
              Retry connection status
            </button>
          </p>
        </Show>
        <Show
          when={
            entries().some((tool) => tool.slug === 'github') &&
            connected.state('github') === 'connected'
          }
        >
          <p class="py-4 text-center text-sm text-ink-muted">
            GitHub connected. Choose repositories to sync with Quewd.{' '}
            <button
              type="button"
              class="underline"
              onClick={context.configureGithubRepositories}
            >
              Configure GitHub repositories
            </button>
          </p>
        </Show>
        <Show
          when={entries().some((tool) => offer(tool.slug) === 'comingSoon')}
        >
          <p class="py-4 text-center text-sm text-ink-muted">
            Integrations marked coming soon aren't set up yet. You can continue
            without them.
          </p>
        </Show>
        <Show when={appsOffered() && catalog.failed()}>
          <p role="alert" class="py-6 text-center text-sm text-ink-muted">
            Couldn't load integrations.{' '}
            <button type="button" class="underline" onClick={catalog.retry}>
              Try again
            </button>
          </p>
        </Show>
        <Show when={appsOffered() && catalog.fetching()}>
          <p role="status" class="py-6 text-center text-sm text-ink-muted">
            Loading integrations…
          </p>
        </Show>
        <Show
          when={
            appsOffered() &&
            !catalog.fetching() &&
            !catalog.failed() &&
            entries().length === 0 &&
            !catalog.hasMore()
          }
        >
          <p class="py-6 text-center text-sm text-ink-muted">
            No integrations match “{catalog.search()}”. Try another name.
          </p>
        </Show>
        <Show when={appsOffered() && catalog.hasMore()}>
          <button
            type="button"
            disabled={catalog.fetching()}
            onClick={catalog.loadMore}
            class="mx-auto block rounded-full border border-edge px-4 py-2 text-sm text-ink-muted disabled:opacity-40"
          >
            Load more
          </button>
        </Show>
      </div>
      <div class="sticky bottom-0 z-10 bg-surface pb-[var(--safe-bottom,0px)]">
        {/* Connecting is optional: Continue never waits on it. */}
        <ContinueButton onClick={props.onContinue} />
        <Show when={props.onSkip}>
          {(skip) => (
            <div class="flex justify-center pb-3">
              <SkipButton onClick={skip()} />
            </div>
          )}
        </Show>
      </div>
    </div>
  );
}
