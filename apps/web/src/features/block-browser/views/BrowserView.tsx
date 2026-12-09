import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { openExternalUrl } from '@core/util/url';
import ArrowClockwiseIcon from '@icon/system/regular/arrow-clockwise.svg';
import ArrowLeftIcon from '@icon/system/regular/arrow-left.svg';
import ArrowRightIcon from '@icon/system/regular/arrow-right.svg';
import ArrowSquareOutIcon from '@icon/system/regular/arrow-square-out.svg';
import GlobeIcon from '@icon/system/regular/globe.svg';
import XIcon from '@icon/system/regular/x.svg';
import { Button } from '@ui';
import {
  createResource,
  createSignal,
  Match,
  onCleanup,
  onMount,
  Show,
  Switch,
} from 'solid-js';
import { addressBarDestination, safeWebUrl } from '../core/address';
import { boundsChanged, browserBoundsFor } from '../core/placement';
import {
  actOnBrowser,
  type BrowserBounds,
  type BrowserPageState,
  browserAvailable,
  closeBrowser,
  navigateBrowser,
  openBrowser,
  placeBrowser,
  watchBrowser,
} from '../queries/browser-bridge';

const SURFACE = 'browser-split';

/** Selectors of app layers that draw above a split: menus, dialogs, popovers. */
const OVERLAY_SELECTOR =
  '[role="dialog"],[role="menu"],[role="listbox"],[data-kb-popper-content-wrapper]';

/**
 * A browser tab inside a split. The page itself is a native Chromium view the
 * desktop shell lays exactly over the empty area below this toolbar; the view
 * follows the split's size and hides whenever the split is hidden or an app
 * menu or dialog opens over it, since a native view always draws on top.
 */
export function BrowserView(props: { url?: string; tabId?: string }) {
  const [available] = createResource(browserAvailable);
  const startUrl = () => (props.url && safeWebUrl(props.url)) || undefined;

  return (
    <div class="flex size-full min-h-0 flex-col bg-surface">
      <Switch>
        <Match when={available.loading}>{null}</Match>
        <Match when={available() === true}>
          <BrowserTab url={startUrl()} tabId={props.tabId} />
        </Match>
        <Match when={available() === false}>
          <BrowserUnavailable url={startUrl()} />
        </Match>
      </Switch>
    </div>
  );
}

function BrowserTab(props: { url?: string; tabId?: string }) {
  // An agent's tab arrives with the id its tool already named.
  const id = props.tabId ?? crypto.randomUUID();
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
    const pending = openBrowser(id, url, bounds);
    opening = Promise.resolve(pending);
    fireAndForget(pending, SURFACE);
  };

  const overlayOpen = () => document.querySelector(OVERLAY_SELECTOR) !== null;

  // A native view can't follow the DOM, so its place is read every frame and
  // sent only when it changes.
  const follow = () => {
    frame = requestAnimationFrame(follow);
    if (!opened()) return;
    const next = browserBoundsFor({
      connected: host.isConnected,
      rect: host.getBoundingClientRect(),
      pageHidden: document.hidden,
      covered: overlayOpen(),
      // A background tab's layer is `visibility: hidden`, which its
      // descendants inherit.
      parked: getComputedStyle(host).visibility === 'hidden',
    });
    if (!boundsChanged(placed, next)) return;
    placed = next;
    fireAndForget(placeBrowser(id, next), SURFACE);
  };

  const go = (url: string) => {
    setPage((state) => ({ ...state, url, loading: true }));
    setAddress(url);
    if (!opened()) {
      const rect = host.getBoundingClientRect();
      placed = {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
      };
      setOpened(true);
      open(url, placed);
      return;
    }
    fireAndForget(navigateBrowser(id, url), SURFACE);
  };

  onMount(() => {
    if (props.url) {
      const rect = host.getBoundingClientRect();
      placed = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      open(props.url, placed);
    } else {
      input.focus();
    }
    frame = requestAnimationFrame(follow);
  });

  const unlisten = watchBrowser(id, (state) => {
    setPage((before) => ({
      ...state,
      title: state.title ?? before.title,
      loading: state.loading ?? before.loading,
    }));
    if (!editing()) setAddress(state.url);
  });

  onCleanup(() => {
    cancelAnimationFrame(frame);
    const closeAfterOpen = async () => {
      await opening;
      return closeBrowser(id);
    };
    fireAndForget(closeAfterOpen(), SURFACE);
    fireAndForget(stopWatching(unlisten), SURFACE);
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

  return (
    <>
      <form
        class="flex h-10 shrink-0 items-center gap-1 border-b border-edge-muted px-2"
        onSubmit={submit}
      >
        <Button
          aria-label={t('browserTab.back')}
          tooltip={t('browserTab.back')}
          variant="ghost"
          size="icon-sm"
          type="button"
          disabled={!page().canGoBack}
          onClick={() => fireAndForget(actOnBrowser(id, 'back'), SURFACE)}
        >
          <ArrowLeftIcon class="size-4" />
        </Button>
        <Button
          aria-label={t('browserTab.forward')}
          tooltip={t('browserTab.forward')}
          variant="ghost"
          size="icon-sm"
          type="button"
          disabled={!page().canGoForward}
          onClick={() => fireAndForget(actOnBrowser(id, 'forward'), SURFACE)}
        >
          <ArrowRightIcon class="size-4" />
        </Button>
        <Button
          aria-label={reloadLabel()}
          tooltip={reloadLabel()}
          variant="ghost"
          size="icon-sm"
          type="button"
          disabled={!opened()}
          onClick={() =>
            fireAndForget(
              actOnBrowser(id, page().loading ? 'stop' : 'reload'),
              SURFACE
            )
          }
        >
          <Show
            when={page().loading}
            fallback={<ArrowClockwiseIcon class="size-4" />}
          >
            <XIcon class="size-4" />
          </Show>
        </Button>
        <label class="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md bg-ink/4 px-2.5 text-sm">
          <GlobeIcon class="size-3.5 shrink-0 text-ink-muted" />
          <input
            ref={input}
            data-browser-address
            aria-label={t('browserTab.address')}
            class="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-extra-muted"
            placeholder={t('browserTab.addressPlaceholder')}
            spellcheck={false}
            autocomplete="off"
            value={address()}
            onFocus={(event) => {
              setEditing(true);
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
          aria-label={t('browserTab.openInSystemBrowser')}
          tooltip={t('browserTab.openInSystemBrowser')}
          variant="ghost"
          size="icon-sm"
          type="button"
          disabled={!page().url}
          onClick={() => fireAndForget(openExternalUrl(page().url), SURFACE)}
        >
          <ArrowSquareOutIcon class="size-4" />
        </Button>
      </form>
      <div
        ref={host}
        data-browser-page
        class="relative min-h-0 flex-1 bg-surface"
      >
        <Show when={!opened()}>
          <div class="flex size-full items-center justify-center text-sm text-ink-muted">
            {t('browserTab.emptyPage')}
          </div>
        </Show>
      </div>
    </>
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
      <Show when={props.url}>
        {(url) => (
          <Button
            variant="secondary"
            onClick={() => fireAndForget(openExternalUrl(url()), SURFACE)}
          >
            {t('browserTab.openHostInSystemBrowser', {
              host: new URL(url()).host,
            })}
          </Button>
        )}
      </Show>
    </div>
  );
}
