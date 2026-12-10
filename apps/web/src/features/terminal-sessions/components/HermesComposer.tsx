import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { Button } from '@ui';
import { createSignal, Show } from 'solid-js';
import type { BridgeClient } from '../core/bridge';
import { bridgeClient } from '../core/live';

/** Reply to a Hermes conversation, on the channel Hermes lists for it. */
export function HermesComposer(props: {
  conversationKey: string;
  onSent?: () => void;
  client?: BridgeClient;
}) {
  const client = () => props.client ?? bridgeClient();
  const [text, setText] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string>();

  const send = async () => {
    if (busy() || text().trim() === '') return;
    setError(undefined);
    setBusy(true);
    const result = await client().hermesSend(props.conversationKey, text());
    setBusy(false);
    if (result.kind === 'sent') {
      setText('');
      props.onSent?.();
    } else if (result.kind === 'unknown') {
      // It may have gone out: clear the box so it is not sent twice.
      setText('');
      setError(t('agentWork.hermesSendUnknown'));
    } else {
      setError(t('agentWork.hermesSendFailed'));
    }
  };

  return (
    <div
      class="shrink-0 border-t border-edge-muted px-4 py-3"
      data-hermes-composer
    >
      <div class="mx-auto flex max-w-3xl flex-col gap-2">
        <div class="flex items-end gap-2">
          <textarea
            class="min-h-10 flex-1 resize-none rounded-lg border border-edge-muted bg-transparent px-3 py-2 text-sm text-ink outline-none focus:border-edge"
            rows={2}
            placeholder={t('agentWork.hermesComposePlaceholder')}
            value={text()}
            onInput={(event) => setText(event.currentTarget.value)}
          />
          <Button
            variant="primary"
            size="sm"
            disabled={busy() || text().trim() === ''}
            data-hermes-send
            onClick={() => fireAndForget(send(), 'hermes.send')}
          >
            {busy() ? t('agentWork.hermesSending') : t('agentWork.hermesSend')}
          </Button>
        </div>
        <Show when={error()}>
          <p class="text-xs text-failure">{error()}</p>
        </Show>
      </div>
    </div>
  );
}
