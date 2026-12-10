import { Topbar } from '@app/features/agents-view/components/Topbar';
import { t } from '@app/lib/i18n';
import { createEffect, For, on, Show } from 'solid-js';
import {
  type HermesConversation,
  hermesPlatformLabel,
  hermesTitle,
} from '../core/bridge';
import { createHermesMirror } from '../core/live';
import { HermesComposer } from './HermesComposer';

/** A read-only view of one Hermes conversation, refreshed while open. */
export function HermesPane(props: {
  conversation: HermesConversation;
  onBack?: () => void;
}) {
  const live = createHermesMirror(props.conversation.key);
  let scroller: HTMLDivElement | undefined;
  createEffect(
    on(
      () => live.messages().length,
      () =>
        queueMicrotask(() => {
          if (scroller) scroller.scrollTop = scroller.scrollHeight;
        })
    )
  );
  return (
    <div class="flex h-full min-h-0 flex-col" data-hermes-mirror>
      <Topbar title={hermesTitle(props.conversation)} onBack={props.onBack} />
      <div class="flex shrink-0 items-center gap-3 border-b border-edge-muted px-4 py-2 text-xs text-ink-muted">
        <span class="font-medium">{t('agentWork.hermes')}</span>
        <span>{hermesPlatformLabel(props.conversation.platform)}</span>
      </div>
      <div ref={scroller} class="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div class="mx-auto flex max-w-3xl flex-col gap-3">
          <Show
            when={live.loaded()}
            fallback={
              <p class="text-sm text-ink-muted">
                {t('agentWork.mirrorReading')}
              </p>
            }
          >
            <Show
              when={live.messages().length > 0}
              fallback={
                <p class="text-sm text-ink-muted">
                  {t('agentWork.hermesNoMessages')}
                </p>
              }
            >
              <For each={live.messages()}>
                {(message) => (
                  <div
                    class="whitespace-pre-wrap break-words text-sm text-ink"
                    classList={{
                      'self-end max-w-[85%] rounded-2xl bg-hover px-3.5 py-2':
                        message.role === 'user',
                      'leading-relaxed': message.role !== 'user',
                    }}
                  >
                    {message.text}
                  </div>
                )}
              </For>
            </Show>
          </Show>
        </div>
      </div>
      <HermesComposer conversationKey={props.conversation.key} />
    </div>
  );
}
