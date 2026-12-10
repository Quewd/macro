import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import { Button } from '@ui';
import { createSignal, Show } from 'solid-js';
import {
  type BridgeClient,
  type HermesDraft,
  hermesPlatformLabel,
} from '../core/bridge';
import { bridgeClient } from '../core/live';

/**
 * Reply to a Hermes conversation in two steps: Review holds the message on
 * the bridge and shows exactly who it goes to; only Send sends that draft.
 */
export function HermesComposer(props: {
  conversationKey: string;
  onSent?: () => void;
  client?: BridgeClient;
}) {
  const client = () => props.client ?? bridgeClient();
  const [text, setText] = createSignal('');
  const [draft, setDraft] = createSignal<HermesDraft>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string>();

  const review = async () => {
    setError(undefined);
    setBusy(true);
    const held = await client().hermesDraft(props.conversationKey, text());
    setBusy(false);
    if (held) setDraft(held);
    else setError(t('agentWork.hermesDraftFailed'));
  };

  const send = async () => {
    const held = draft();
    if (!held) return;
    setBusy(true);
    const sent = await client().hermesSend(held.id);
    setBusy(false);
    setDraft(undefined);
    if (sent) {
      setText('');
      props.onSent?.();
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
        <Show
          when={draft()}
          fallback={
            <div class="flex items-end gap-2">
              <textarea
                class="min-h-10 flex-1 resize-none rounded-lg border border-edge-muted bg-transparent px-3 py-2 text-sm text-ink outline-none focus:border-edge"
                rows={2}
                placeholder={t('agentWork.hermesComposePlaceholder')}
                value={text()}
                onInput={(event) => setText(event.currentTarget.value)}
              />
              <Button
                variant="secondary"
                size="sm"
                disabled={busy() || text().trim() === ''}
                onClick={() => fireAndForget(review(), 'hermes.draft')}
              >
                {t('agentWork.hermesReview')}
              </Button>
            </div>
          }
        >
          {(held) => (
            <div
              class="flex flex-col gap-2 rounded-lg border border-edge-muted p-3"
              data-hermes-confirm
            >
              <p class="text-xs font-medium text-ink-muted">
                {t('agentWork.hermesConfirmTo', {
                  name: held().to,
                  platform: hermesPlatformLabel(held().platform),
                })}
              </p>
              <p class="whitespace-pre-wrap break-words text-sm text-ink">
                {held().text}
              </p>
              <div class="flex justify-end gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy()}
                  onClick={() => setDraft(undefined)}
                >
                  {t('agentWork.hermesCancel')}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  disabled={busy()}
                  data-hermes-send
                  onClick={() => fireAndForget(send(), 'hermes.send')}
                >
                  {busy()
                    ? t('agentWork.hermesSending')
                    : t('agentWork.hermesSend')}
                </Button>
              </div>
            </div>
          )}
        </Show>
        <Show when={error()}>
          <p class="text-xs text-failure">{error()}</p>
        </Show>
      </div>
    </div>
  );
}
