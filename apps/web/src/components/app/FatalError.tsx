import { AuthButton } from '@app/features/auth/components/form-fields';
import { QuewdMarkTile } from '@app/features/onboarding/components/quewd-mark-icon';
import { freshPageUrl } from '@app/observability/reload';
import { fireAndForget } from '@core/util/fireAndForget';
import { keepsBrokenFiles } from '@core/util/keepsBrokenFiles';
import { loadReport } from '@core/util/loadReport';
import {
  freshLoadedThisBuild,
  reloadedForFailedLoad,
  reloadingAfterFailedLoad,
} from '@core/util/reloadForNewerBuild';
import { repairBeforeReload } from '@core/util/servedBuild';
import { Telemetry } from '@quewd/observability';
import { Result, ResultAsync } from 'neverthrow';
import { createSignal, onCleanup, onMount, Show } from 'solid-js';

interface FatalErrorProps {
  error?: unknown;
  /** Kept for the ErrorBoundary signature; Reload reloads the page instead. */
  reset?: () => void;
}

/** The message and stack the "Copy details" link puts on the clipboard,
 * followed by the load report when it is ready. */
export function fatalErrorDetails(error: unknown, report?: string): string {
  const head =
    error instanceof Error
      ? [`${error.name}: ${error.message}`, error.stack ?? '']
      : [String(error ?? 'Unknown error')];
  return [...head, `URL: ${window.location.href}`, report ?? '']
    .filter(Boolean)
    .join('\n');
}

const PRESSES_KEY = 'quewd:crash-reloads';

/** Counts Reload presses on this screen in this tab; true from the second
 * on. Without storage every press counts as a first. */
function pressedBefore(): boolean {
  const count = Result.fromThrowable(
    () => {
      const n = Number(sessionStorage.getItem(PRESSES_KEY) ?? '0') || 0;
      sessionStorage.setItem(PRESSES_KEY, String(n + 1));
      return n;
    },
    () => ({ kind: 'storage-unavailable' as const })
  )();
  return count.unwrapOr(0) > 0;
}

/** How long a reload may take before the screen says it did not finish. */
export const RELOAD_STALL_MS = 15_000;

/**
 * Whether a press should load fresh: always on WebKit, which can keep
 * cut-off files in the tab's memory where a plain reload never replaces them;
 * elsewhere from the second press, or once the tab already reloaded for a
 * failed file.
 */
function pressLoadsFresh(): boolean {
  const again = pressedBefore();
  return keepsBrokenFiles() || again || reloadedForFailedLoad();
}

/** Replaces app files the browser kept broken, then loads `href` again. */
async function reloadRepaired(
  href: string = window.location.href
): Promise<void> {
  const fresh = pressLoadsFresh();
  await repairBeforeReload();
  if (fresh) window.location.replace(freshPageUrl(href));
  else if (href === window.location.href) window.location.reload();
  else window.location.href = href;
}

/**
 * The full-page crash screen. It is drawn on its own black surface with plain
 * buttons, not inside a dialog or the app layout, so it still shows when the
 * layout itself is what crashed. The error text stays hidden; "Copy details"
 * puts it on the clipboard for a bug report.
 */
export function FatalError(props: FatalErrorProps) {
  Telemetry.error(props.error || 'Unknown error', {
    url: window.location.href,
  });
  const [copied, setCopied] = createSignal(false);
  const [reloading, setReloading] = createSignal(false);
  // A reload that hasn't replaced this page after a while did not get
  // through: say so, and let Reload be pressed again.
  const [stalled, setStalled] = createSignal(false);
  let stallTimer: ReturnType<typeof setTimeout> | undefined;
  const watchForStall = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      setStalled(true);
      setReloading(false);
    }, RELOAD_STALL_MS);
  };
  onMount(() => {
    if (reloadingAfterFailedLoad()) watchForStall();
  });
  onCleanup(() => clearTimeout(stallTimer));
  // The app is already loading again by itself: show that, not a failure.
  const loadingAgain = () => reloadingAfterFailedLoad() && !stalled();
  // A fresh load of this build already failed, or a reload stalled: the
  // connection is the problem, and the message says what helps.
  const connectionTrouble = () => stalled() || freshLoadedThisBuild();
  // Built as the screen shows, so a press copies it at once: Safari only
  // lets a page write the clipboard straight from the press.
  const [report, setReport] = createSignal<string>();
  onMount(() => {
    fireAndForget(
      (async () => setReport(await loadReport(props.error)))(),
      'fatal-error-report'
    );
  });

  const reload = (href?: string) => {
    if (reloading()) return;
    setReloading(true);
    watchForStall();
    fireAndForget(reloadRepaired(href), 'fatal-error');
  };

  const copyDetails = async () => {
    const written = await ResultAsync.fromPromise(
      navigator.clipboard.writeText(fatalErrorDetails(props.error, report())),
      () => ({ kind: 'clipboard-blocked' as const })
    );
    if (written.isErr()) return;
    setCopied(true);
  };

  return (
    <div
      role="alert"
      class="fixed inset-0 z-[2147483000] flex items-center justify-center overflow-y-auto bg-page px-6 py-10 font-sans text-ink"
    >
      <div class="flex w-full max-w-sm flex-col items-center text-center">
        <QuewdMarkTile />
        <Show
          when={!loadingAgain()}
          fallback={
            <h1
              data-loading-again
              aria-busy="true"
              class="mt-8 font-[Roboto_Slab_Variable] text-[30px] font-[315] leading-[1.2] tracking-[-.025em] [text-wrap:balance] sm:text-[36px]"
            >
              Loading Quewd again…
            </h1>
          }
        >
          <h1
            data-fatal-error
            class="mt-8 font-[Roboto_Slab_Variable] text-[30px] font-[315] leading-[1.2] tracking-[-.025em] [text-wrap:balance] sm:text-[36px]"
          >
            <Show when={connectionTrouble()} fallback="Something went wrong">
              Quewd couldn't finish loading
            </Show>
          </h1>
          <p class="mt-4 text-sm leading-6 text-ink-muted [text-wrap:balance] sm:text-[15px]">
            <Show
              when={connectionTrouble()}
              fallback="Quewd hit a problem loading this screen. Reload to try again."
            >
              The connection dropped while Quewd was loading. When your signal
              is back, press Reload, or close Quewd and open it again.
            </Show>
          </p>
          <div class="mt-9 flex w-full flex-col gap-3">
            <AuthButton onClick={() => reload()} aria-busy={reloading()}>
              <Show when={reloading()} fallback="Reload">
                Reloading…
              </Show>
            </AuthButton>
            <AuthButton
              variant="secondary"
              onClick={() => reload(window.location.origin + '/app')}
            >
              Go home
            </AuthButton>
          </div>
        </Show>
        <button
          type="button"
          class="mt-6 text-xs text-ink-extra-muted underline-offset-4 hover:text-ink-muted hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          onClick={() => fireAndForget(copyDetails(), 'fatal-error')}
        >
          <Show when={copied()} fallback="Copy details">
            Copied
          </Show>
        </button>
      </div>
    </div>
  );
}
