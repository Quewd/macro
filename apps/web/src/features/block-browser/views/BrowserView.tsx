import { openAgentComposer } from '@app/features/agents-view/primitives/open-composer';
import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import { useSplitPanel } from '@components/app/split-layout/layoutUtils';
import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import { hasOverlayTitleBar } from '@core/util/platform';
import { openExternalUrl } from '@core/util/url';
import ArrowClockwiseIcon from '@icon/system/regular/arrow-clockwise.svg';
import ArrowLeftIcon from '@icon/system/regular/arrow-left.svg';
import ArrowRightIcon from '@icon/system/regular/arrow-right.svg';
import ArrowSquareOutIcon from '@icon/system/regular/arrow-square-out.svg';
import DotsThreeIcon from '@icon/system/regular/dots-three.svg';
import FrameCornersIcon from '@icon/system/regular/frame-corners.svg';
import GlobeIcon from '@icon/system/regular/globe.svg';
import PlusIcon from '@icon/system/regular/plus.svg';
import SidebarSimpleIcon from '@icon/system/regular/sidebar-simple.svg';
import SparkleIcon from '@icon/system/regular/sparkle.svg';
import XIcon from '@icon/system/regular/x.svg';
import { Button, Dropdown } from '@ui';
import { cn } from '@ui/utils/classname';
import { ResultAsync } from 'neverthrow';
import {
  createEffect,
  createResource,
  createSignal,
  For,
  type JSX,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js';
import { addressBarDestination, safeWebUrl } from '../core/address';
import { boundsChanged, browserBoundsFor } from '../core/placement';
import {
  addTab,
  closeTab,
  hostOf,
  newTab,
  openInTab,
  type PanelTab,
  type PanelTabs,
  selectTab,
  startTabs,
  tabLabel,
  updatePage,
  webTab,
} from '../core/tabs';
import {
  actOnBrowser,
  type BrowserBounds,
  type BrowserPageState,
  browserAvailable,
  captureBrowser,
  closeBrowser,
  navigateBrowser,
  openBrowser,
  placeBrowser,
  watchBrowser,
} from '../queries/browser-bridge';
import { NewTabView } from './NewTabView';

const SURFACE = 'browser-split';

/** Selectors of app layers that draw above a split: menus, dialogs, popovers. */
const OVERLAY_SELECTOR =
  '[role="dialog"],[role="menu"],[role="listbox"],[data-kb-popper-content-wrapper]';

/**
 * The browser panel, laid out like Codex's in-app browser: a row of tabs at
 * the top of the panel, the page's controls right under it, and the page edge
 * to edge below. Each web tab's page is a native Chromium view the desktop
 * shell lays exactly over its area; it follows the panel's size and hides
 * whenever its tab is in the background or an app menu or dialog opens over
 * it, since a native view always draws on top. "+" adds a tab that shows the
 * launcher until something is picked.
 */
export function BrowserView(props: {
  url?: string;
  tabId?: string;
  /**
   * Set when the browser fills the window's docked right panel instead of a
   * split: its tab row is the panel's top row, level with the window
   * buttons, and `end` (the panel's own toggle) closes it.
   */
  docked?: { onClose: () => void; end: JSX.Element };
}) {
  const [available] = createResource(browserAvailable);
  const startUrl = () => (props.url && safeWebUrl(props.url)) || undefined;

  return (
    <div class="flex size-full min-h-0 flex-col bg-surface">
      <Show when={!available.loading}>
        <BrowserPanel
          url={startUrl()}
          tabId={props.tabId}
          native={available() === true}
          docked={props.docked}
        />
      </Show>
    </div>
  );
}

function BrowserPanel(props: {
  url?: string;
  tabId?: string;
  native: boolean;
  docked?: { onClose: () => void; end: JSX.Element };
}) {
  // Absent in the docked right panel, which is not a split.
  const split = useSplitPanel();
  const closePanel = () => {
    if (props.docked) return props.docked.onClose();
    split?.handle.close();
  };
  // An agent's tab arrives with the id its tool already named.
  // The docked panel opened with no page starts on the launcher, never a
  // blank tab.
  const first =
    props.docked && !props.url && !props.tabId
      ? newTab(crypto.randomUUID())
      : webTab(props.tabId ?? crypto.randomUUID(), props.url ?? '');
  const [tabs, setTabs] = createSignal<PanelTabs>(startTabs(first));
  const keys = () => tabs().tabs.map((tab) => tab.key);
  const tabOf = (key: string) => tabs().tabs.find((tab) => tab.key === key);
  const webOf = (key: string) => {
    const tab = tabOf(key);
    return tab?.kind === 'web' ? tab : undefined;
  };
  const shown = () => tabOf(tabs().active);

  createEffect(() => {
    const tab = shown();
    split?.handle.setDisplayName(
      (tab && tabLabel(tab)) || t('browserTab.newTab')
    );
  });

  const close = (key: string) => {
    const next = closeTab(tabs(), key);
    if (!next) return closePanel();
    setTabs(next);
  };

  const openInNewTab = (key: string, url?: string) =>
    setTabs((state) => openInTab(state, key, crypto.randomUUID(), url ?? ''));

  const shownUrl = () => {
    const tab = shown();
    return tab?.kind === 'web' ? tab.url : '';
  };

  return (
    <>
      <div
        data-browser-tabs
        data-tauri-drag-region
        class={cn(
          'flex shrink-0',
          props.docked ? 'h-12' : 'h-10',
          // Docked, the tabs share the macOS title row with the traffic lights.
          props.docked && hasOverlayTitleBar() && 'h-11',
          'items-center gap-0.5 border-b border-edge-muted pr-1.5 pl-2'
        )}
      >
        <div class="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
          <For each={keys()}>
            {(key) => (
              <Show when={tabOf(key)}>
                {(tab) => (
                  <TabPill
                    tab={tab()}
                    active={key === tabs().active}
                    onSelect={() => setTabs((state) => selectTab(state, key))}
                    onClose={() => close(key)}
                  />
                )}
              </Show>
            )}
          </For>
          <Button
            aria-label={t('browserTab.newTab')}
            tooltip={t('browserTab.newTab')}
            variant="ghost"
            size="icon-sm"
            data-browser-new-tab
            onClick={() =>
              setTabs((state) => addTab(state, newTab(crypto.randomUUID())))
            }
          >
            <PlusIcon class="size-4" />
          </Button>
        </div>
        <Button
          aria-label={t('browserTab.openInSystemBrowser')}
          tooltip={t('browserTab.openInSystemBrowser')}
          variant="ghost"
          size="icon-sm"
          disabled={!shownUrl()}
          onClick={() => fireAndForget(openExternalUrl(shownUrl()), SURFACE)}
        >
          <ArrowSquareOutIcon class="size-4" />
        </Button>
        <Show
          when={props.docked}
          fallback={
            <Button
              aria-label={t('browserTab.closePanel')}
              tooltip={t('browserTab.closePanel')}
              variant="ghost"
              size="icon-sm"
              onClick={closePanel}
            >
              <SidebarSimpleIcon class="size-4 -scale-x-100" />
            </Button>
          }
        >
          {(docked) => docked().end}
        </Show>
      </div>
      {/* Keyed by tab, so a page that changes its title keeps its view. */}
      <For each={keys()}>
        {(key) => (
          <Switch>
            <Match when={webOf(key)}>
              {(web) => (
                <BrowserPage
                  nativeId={web().nativeId}
                  url={web().url || undefined}
                  active={key === tabs().active}
                  native={props.native}
                  onPage={(page) =>
                    setTabs((state) => updatePage(state, web().nativeId, page))
                  }
                />
              )}
            </Match>
            <Match when={tabOf(key)?.kind === 'new'}>
              <div
                class={cn('min-h-0 flex-1', key !== tabs().active && 'hidden')}
              >
                <NewTabView
                  inPanel={{
                    openUrl: (url) => openInNewTab(key, url),
                    leave: () => close(key),
                  }}
                />
              </div>
            </Match>
          </Switch>
        )}
      </For>
    </>
  );
}

function TabPill(props: {
  tab: PanelTab;
  active: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  const label = () => tabLabel(props.tab) ?? t('browserTab.newTab');
  return (
    <div
      data-browser-tab
      data-active={props.active ? '' : undefined}
      class={cn(
        'group/tab flex h-7 max-w-48 min-w-0 shrink items-center rounded-md text-[13px]',
        props.active
          ? 'bg-ink/8 text-ink'
          : 'text-ink-muted hover:bg-ink/4 hover:text-ink'
      )}
    >
      <button
        type="button"
        class="flex h-full min-w-0 flex-1 items-center gap-1.5 pr-1 pl-2"
        aria-current={props.active ? 'page' : undefined}
        onClick={() => props.onSelect()}
        onAuxClick={(event) => {
          if (event.button === 1) props.onClose();
        }}
      >
        <GlobeIcon class="size-3.5 shrink-0 opacity-70" />
        <span class="truncate">{label()}</span>
      </button>
      <button
        type="button"
        aria-label={t('browserTab.closeTab')}
        class={cn(
          'mr-1 flex size-5 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-ink/8 hover:text-ink',
          'invisible group-hover/tab:visible'
        )}
        onClick={() => props.onClose()}
      >
        <XIcon class="size-3" />
      </button>
    </div>
  );
}

/** One web tab: its controls row and the area its native page covers. */
function BrowserPage(props: {
  nativeId: string;
  url?: string;
  active: boolean;
  native: boolean;
  onPage: (page: { url?: string; title?: string }) => void;
}) {
  const id = props.nativeId;
  const [page, setPage] = createSignal<BrowserPageState>({
    id,
    url: props.url ?? '',
    title: '',
    loading: props.url !== undefined,
    canGoBack: false,
    canGoForward: false,
  });
  const [address, setAddress] = createSignal(props.url ?? '');
  const [editing, setEditing] = createSignal(false);
  const [opened, setOpened] = createSignal(props.url !== undefined);
  let host!: HTMLDivElement;
  let input!: HTMLInputElement;
  let placed: BrowserBounds | undefined;
  let frame = 0;
  // The open in flight, so a close never overtakes it and leaves a view behind.
  let opening: Promise<unknown> = Promise.resolve();
  const open = (url: string, bounds: BrowserBounds) => {
    if (!props.native) return;
    const pending = openBrowser(id, url, bounds);
    opening = Promise.resolve(pending);
    fireAndForget(pending, SURFACE);
  };

  const overlayOpen = () => document.querySelector(OVERLAY_SELECTOR) !== null;

  // A native view can't follow the DOM, so its place is read every frame and
  // sent only when it changes.
  const follow = () => {
    frame = requestAnimationFrame(follow);
    if (!opened() || !props.native) return;
    const next = browserBoundsFor({
      connected: host.isConnected,
      rect: host.getBoundingClientRect(),
      pageHidden: document.hidden,
      covered: overlayOpen(),
      // A background desktop tab's layer is `visibility: hidden`, which its
      // descendants inherit; a background browser tab is not displayed.
      parked: getComputedStyle(host).visibility === 'hidden',
    });
    if (!boundsChanged(placed, next)) return;
    placed = next;
    fireAndForget(placeBrowser(id, next), SURFACE);
  };

  const boundsNow = (): BrowserBounds => {
    const rect = host.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  };

  const go = (url: string) => {
    setPage((state) => ({ ...state, url, loading: true }));
    setAddress(url);
    props.onPage({ url });
    if (!opened()) {
      placed = boundsNow();
      setOpened(true);
      open(url, placed);
      return;
    }
    if (props.native) fireAndForget(navigateBrowser(id, url), SURFACE);
  };

  onMount(() => {
    if (props.url) {
      placed = boundsNow();
      open(props.url, placed);
    } else if (props.active) {
      input.focus();
    }
    frame = requestAnimationFrame(follow);
  });

  const unlisten = props.native
    ? watchBrowser(id, (state) => {
        setPage((before) => ({
          ...state,
          title: state.title ?? before.title,
          loading: state.loading ?? before.loading,
        }));
        props.onPage({ url: state.url, title: state.title });
        if (!editing()) setAddress(state.url);
      })
    : undefined;

  onCleanup(() => {
    cancelAnimationFrame(frame);
    if (!props.native) return;
    const closeAfterOpen = async () => {
      await opening;
      return closeBrowser(id);
    };
    fireAndForget(closeAfterOpen(), SURFACE);
    if (unlisten) fireAndForget(stopWatching(unlisten), SURFACE);
  });

  const reloadLabel = () =>
    page().loading ? t('browserTab.stop') : t('browserTab.reload');

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const url = addressBarDestination(address());
    if (!url) return;
    setEditing(false);
    input.blur();
    go(url);
  };

  const askQuewd = () => {
    const manager = globalSplitManager();
    if (!manager || !page().url) return;
    const title = page().title.trim();
    openAgentComposer(manager, true, {
      draft: title ? `${title}\n${page().url}\n` : `${page().url}\n`,
    });
  };

  const capture = async () => {
    const shot = await captureBrowser(id);
    if (shot.isErr()) return toast.failure(t('browserTab.captureFailed'));
    const bytes = Uint8Array.from(atob(shot.value), (char) =>
      char.charCodeAt(0)
    );
    const blob = new Blob([bytes], { type: 'image/png' });
    const copied = await ResultAsync.fromPromise(
      navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]),
      () => undefined
    );
    if (copied.isOk()) toast.success(t('browserTab.captureCopied'));
    else toast.failure(t('browserTab.captureFailed'));
  };

  return (
    <div
      data-browser-page-tab
      class={cn('flex min-h-0 flex-1 flex-col', !props.active && 'hidden')}
    >
      <form
        data-browser-controls
        class="flex h-11 shrink-0 items-center gap-2 px-2"
        onSubmit={submit}
      >
        <div class="flex h-8 items-center rounded-full bg-ink/5 px-0.5">
          <PillIcon
            label={t('browserTab.back')}
            disabled={!page().canGoBack}
            onClick={() => fireAndForget(actOnBrowser(id, 'back'), SURFACE)}
          >
            <ArrowLeftIcon class="size-4" />
          </PillIcon>
          <PillIcon
            label={t('browserTab.forward')}
            disabled={!page().canGoForward}
            onClick={() => fireAndForget(actOnBrowser(id, 'forward'), SURFACE)}
          >
            <ArrowRightIcon class="size-4" />
          </PillIcon>
          <PillIcon
            label={reloadLabel()}
            disabled={!opened() || !props.native}
            onClick={() =>
              fireAndForget(
                actOnBrowser(id, page().loading ? 'stop' : 'reload'),
                SURFACE
              )
            }
          >
            <Show
              when={page().loading && props.native}
              fallback={<ArrowClockwiseIcon class="size-4" />}
            >
              <XIcon class="size-4" />
            </Show>
          </PillIcon>
        </div>
        <button
          type="button"
          data-browser-ask
          class="flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-ink/5 px-3 text-[13px] text-ink hover:bg-ink/8 disabled:opacity-50"
          disabled={!page().url}
          onClick={askQuewd}
        >
          <SparkleIcon class="size-3.5" />
          {t('browserTab.askQuewd')}
        </button>
        <label class="flex h-8 min-w-0 flex-1 items-center rounded-full bg-ink/7 px-4 text-[13px] focus-within:bg-ink/10">
          <input
            ref={input}
            data-browser-address
            aria-label={t('browserTab.address')}
            class={cn(
              'min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-extra-muted',
              !editing() && 'text-center'
            )}
            placeholder={t('browserTab.addressPlaceholder')}
            spellcheck={false}
            autocomplete="off"
            value={editing() ? address() : hostOf(page().url) || address()}
            onFocus={(event) => {
              setEditing(true);
              event.currentTarget.value = address();
              event.currentTarget.select();
            }}
            onBlur={() => {
              setEditing(false);
              setAddress(page().url);
            }}
            onInput={(event) => setAddress(event.currentTarget.value)}
          />
        </label>
        <Button
          aria-label={t('browserTab.capture')}
          tooltip={t('browserTab.capture')}
          variant="ghost"
          size="icon-sm"
          type="button"
          disabled={!opened() || !props.native}
          onClick={() => fireAndForget(capture(), SURFACE)}
        >
          <FrameCornersIcon class="size-4" />
        </Button>
        <Dropdown>
          <Dropdown.Trigger
            variant="ghost"
            size="icon-sm"
            aria-label={t('browserTab.more')}
          >
            <DotsThreeIcon class="size-4" />
          </Dropdown.Trigger>
          <Dropdown.Content class="min-w-48">
            <Dropdown.Group>
              <Dropdown.Item
                disabled={!page().url}
                onSelect={() =>
                  fireAndForget(openExternalUrl(page().url), SURFACE)
                }
              >
                {t('browserTab.openInSystemBrowser')}
              </Dropdown.Item>
              <Dropdown.Item
                disabled={!page().url}
                onSelect={() =>
                  fireAndForget(
                    navigator.clipboard.writeText(page().url),
                    SURFACE
                  )
                }
              >
                {t('browserTab.copyLink')}
              </Dropdown.Item>
            </Dropdown.Group>
          </Dropdown.Content>
        </Dropdown>
      </form>
      <div
        ref={host}
        data-browser-page
        class="relative min-h-0 flex-1 bg-surface"
      >
        <Switch>
          <Match when={!props.native}>
            <BrowserUnavailable url={page().url || undefined} />
          </Match>
          <Match when={!opened()}>
            <div class="flex size-full items-center justify-center text-sm text-ink-muted">
              {t('browserTab.emptyPage')}
            </div>
          </Match>
        </Switch>
      </div>
    </div>
  );
}

function PillIcon(props: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  children: JSX.Element;
}) {
  return (
    <Button
      aria-label={props.label}
      tooltip={props.label}
      variant="ghost"
      size="icon-sm"
      type="button"
      class="rounded-full"
      disabled={props.disabled}
      onClick={() => props.onClick()}
    >
      {props.children}
    </Button>
  );
}

async function stopWatching(
  watching: ReturnType<typeof watchBrowser>
): Promise<void> {
  const unlisten = await watching;
  if (unlisten.isOk()) unlisten.value();
}

function BrowserUnavailable(props: { url?: string }) {
  return (
    <div class="flex size-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-ink-muted">
      <GlobeIcon class="size-6" />
      <p>{t('browserTab.desktopOnly')}</p>
      <Show when={props.url && hostOf(props.url) && props.url}>
        {(url) => (
          <Button
            variant="secondary"
            onClick={() => fireAndForget(openExternalUrl(url()), SURFACE)}
          >
            {t('browserTab.openHostInSystemBrowser', { host: hostOf(url()) })}
          </Button>
        )}
      </Show>
    </div>
  );
}
