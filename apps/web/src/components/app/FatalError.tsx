import { AuthButton } from '@app/features/auth/components/form-fields';
import { QuewdMarkTile } from '@app/features/onboarding/components/quewd-mark-icon';
import { fireAndForget } from '@core/util/fireAndForget';
import { repairBeforeReload } from '@core/util/servedBuild';
import { Telemetry } from '@quewd/observability';
import { ResultAsync } from 'neverthrow';
import { createSignal, Show } from 'solid-js';

interface FatalErrorProps {
  error?: unknown;
  /** Kept for the ErrorBoundary signature; Reload reloads the page instead. */
  reset?: () => void;
}

/** The message and stack the "Copy details" link puts on the clipboard. */
export function fatalErrorDetails(error: unknown): string {
  if (error instanceof Error) {
    return [
      `${error.name}: ${error.message}`,
      error.stack ?? '',
      `URL: ${window.location.href}`,
    ]
      .filter(Boolean)
      .join('\n');
  }
  return `${String(error ?? 'Unknown error')}\nURL: ${window.location.href}`;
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

  const copyDetails = async () => {
    const written = await ResultAsync.fromPromise(
      navigator.clipboard.writeText(fatalErrorDetails(props.error)),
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
          <AuthButton
            onClick={() => fireAndForget(reloadRepaired(), 'fatal-error')}
          >
            Reload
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
