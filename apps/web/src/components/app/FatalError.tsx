import { AuthButton } from '@app/features/auth/components/form-fields';
import { QuewdMarkTile } from '@app/features/onboarding/components/quewd-mark-icon';
import { fireAndForget } from '@core/util/fireAndForget';
import { loadReport } from '@core/util/loadReport';
import { repairBeforeReload } from '@core/util/servedBuild';
import { Telemetry } from '@quewd/observability';
import { ResultAsync } from 'neverthrow';
import { createSignal, onMount, Show } from 'solid-js';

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

/** Replaces app files the browser kept broken, then loads the page again, so
 * Reload fixes a screen whose code the browser kept as a broken copy. */
async function reloadRepaired(): Promise<void> {
  await repairBeforeReload();
  window.location.reload();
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
  // Built as the screen shows, so a press copies it at once: Safari only
  // lets a page write the clipboard straight from the press.
  const [report, setReport] = createSignal<string>();
  onMount(() => {
    fireAndForget(
      (async () => setReport(await loadReport(props.error)))(),
      'fatal-error-report'
    );
  });

  const reload = () => {
    if (reloading()) return;
    setReloading(true);
    fireAndForget(reloadRepaired(), 'fatal-error');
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
        <h1
          data-fatal-error
          class="mt-8 font-[Roboto_Slab_Variable] text-[30px] font-[315] leading-[1.2] tracking-[-.025em] [text-wrap:balance] sm:text-[36px]"
        >
          Something went wrong
        </h1>
        <p class="mt-4 text-sm leading-6 text-ink-muted [text-wrap:balance] sm:text-[15px]">
          Quewd hit a problem loading this screen. Reload to try again.
        </p>
        <div class="mt-9 flex w-full flex-col gap-3">
          <AuthButton onClick={reload} aria-busy={reloading()}>
            <Show when={reloading()} fallback="Reload">
              Reloading…
            </Show>
          </AuthButton>
          <AuthButton
            variant="secondary"
            onClick={() => {
              window.location.href = window.location.origin + '/app';
            }}
          >
            Go home
          </AuthButton>
        </div>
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
