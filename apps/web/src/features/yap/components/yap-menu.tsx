import { t } from '@app/lib/i18n';
import { Button } from '@ui';
import { createSignal, onCleanup, onMount, Show } from 'solid-js';
import { Portal } from 'solid-js/web';
import { closeYap, openYap, yapPanel } from '../primitives/yap-store';
import { selectionToYap } from '../surfaces/dom';

const MIN_CHARS = 12;

/**
 * One Yap for every conversation. Select words or messages in any surface that
 * marks its rows (`data-yap-row`) and a Yap button appears; the answer opens
 * in a panel with Copy. Mounted once, in the app root.
 */
export function YapMenu() {
  const [anchor, setAnchor] = createSignal<
    { x: number; y: number; text: string; rows: number } | undefined
  >();

  const refresh = () => {
    const selection = getSelection();
    const picked = selectionToYap(selection);
    if (!picked || picked.text.length < MIN_CHARS || !selection) {
      setAnchor(undefined);
      return;
    }
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    if (!rect.width && !rect.height) {
      setAnchor(undefined);
      return;
    }
    setAnchor({
      x: Math.min(Math.max(rect.right, 40), window.innerWidth - 40),
      y: Math.max(rect.top - 8, 8),
      ...picked,
    });
  };

  onMount(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChange = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 150);
    };
    document.addEventListener('selectionchange', onChange);
    onCleanup(() => {
      clearTimeout(timer);
      document.removeEventListener('selectionchange', onChange);
    });
  });

  const copy = async (text: string) => {
    await navigator.clipboard?.writeText(text);
  };

  return (
    <Portal>
      <Show when={anchor()}>
        {(a) => (
          <div
            data-yap-button
            class="fixed z-[1000] -translate-x-full -translate-y-full"
            style={{ left: `${a().x}px`, top: `${a().y}px` }}
            // Keep the selection alive while the button is pressed.
            onPointerDown={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
          >
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                void openYap(a().text, a().rows);
                setAnchor(undefined);
                getSelection()?.removeAllRanges();
              }}
            >
              {t('yap.button')}
            </Button>
          </div>
        )}
      </Show>
      <Show when={yapPanel().phase !== 'closed'}>
        <div
          role="dialog"
          aria-label={t('yap.panel')}
          data-yap-panel
          class="fixed z-[1000] bottom-4 right-4 left-4 sm:left-auto sm:w-[420px] max-h-[60vh] overflow-auto rounded-2xl border border-edge bg-panel p-4 shadow-xl"
        >
          <div class="mb-2 flex items-center justify-between gap-2">
            <span class="text-sm font-medium">{t('yap.panel')}</span>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('yap.close')}
              onClick={closeYap}
            >
              {t('yap.close')}
            </Button>
          </div>
          {(() => {
            const state = yapPanel();
            if (state.phase === 'loading')
              return <p class="text-sm text-ink-muted">{t('yap.working')}</p>;
            if (state.phase === 'error')
              return <p class="text-sm text-failure">{t('yap.failed')}</p>;
            if (state.phase !== 'done') return null;
            const { result } = state;
            return (
              <>
                <p
                  data-yap-result
                  class="whitespace-pre-wrap text-sm leading-snug"
                >
                  {result.text}
                </p>
                <p class="mt-2 text-xs text-ink-muted">
                  {result.model === 'none'
                    ? t('yap.alreadyShort')
                    : t('yap.counts', {
                        before: state.before,
                        after: state.after,
                      })}
                </p>
                <Show when={state.rows > 1}>
                  <p data-yap-loaded class="mt-1 text-xs text-ink-muted">
                    {t('yap.loadedMessages', { count: state.rows })}
                  </p>
                </Show>
                <Show when={!result.guarded}>
                  <p data-yap-lossy class="mt-1 text-xs text-ink-muted">
                    {t('yap.lossy')}
                  </p>
                </Show>
                <Show when={result.missing.length > 0}>
                  <p class="mt-1 text-xs text-failure">
                    {t('yap.missing', { facts: result.missing.join(', ') })}
                  </p>
                </Show>
                <div class="mt-3 flex justify-end">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => copy(result.text)}
                  >
                    {t('yap.copy')}
                  </Button>
                </div>
              </>
            );
          })()}
        </div>
      </Show>
    </Portal>
  );
}
