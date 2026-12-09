import { CollapsibleSection, ViewSidebar } from '@app/components/view-shell';
import { ConversationRowRoot } from '@app/features/agents-view/components/conversation-row/root';
import { ConversationRowStatus } from '@app/features/agents-view/components/conversation-row/status';
import { ConversationRowTitle } from '@app/features/agents-view/components/conversation-row/title';
import { ConversationRowTrailing } from '@app/features/agents-view/components/conversation-row/trailing';
import { compactAge } from '@app/features/agents-view/core/format-age';
import { formatLocale, t } from '@app/lib/i18n';
import { cn } from '@ui';
import { createMemo, createSignal, For, Show } from 'solid-js';
import {
  type HermesConversation,
  hermesPlatformLabel,
  hermesTitle,
} from '../core/bridge';
import { createHermesConversationList } from '../core/live';

export function hermesConversationKey(conversation: HermesConversation) {
  return `hermes:${conversation.key}`;
}

function updatedMs(conversation: HermesConversation): number | undefined {
  const at = conversation.updatedAt ? Date.parse(conversation.updatedAt) : NaN;
  return Number.isNaN(at) ? undefined : at;
}

/**
 * Hermes' conversations on this Mac, read through the local bridge.
 * Renders nothing unless Hermes answers.
 */
export function HermesSection(props: {
  activeKey?: string;
  search?: string;
  onOpen: (conversation: HermesConversation) => void;
}) {
  const conversations = createHermesConversationList();
  const [open, setOpen] = createSignal(true);
  const rows = createMemo(() => {
    const query = props.search?.trim().toLowerCase();
    return query
      ? conversations().filter((c) =>
          `${c.name} ${hermesPlatformLabel(c.platform)}`
            .toLowerCase()
            .includes(query)
        )
      : conversations();
  });
  return (
    <Show when={conversations().length > 0}>
      <CollapsibleSection.Root
        open={open()}
        onOpenChange={setOpen}
        class={cn(
          'flex min-h-0 flex-col',
          open() ? 'max-h-(--pinned-section-cap)' : 'shrink-0'
        )}
        data-hermes-conversations
      >
        <CollapsibleSection.Header>
          <CollapsibleSection.Trigger>
            <span>{t('agentWork.hermes')}</span>
            <CollapsibleSection.Indicator />
          </CollapsibleSection.Trigger>
        </CollapsibleSection.Header>
        <CollapsibleSection.Content class="flex min-h-0 flex-col">
          <ViewSidebar.Nav
            class="min-h-0 shrink overflow-auto"
            aria-label={t('agentWork.hermesConversations')}
          >
            <For each={rows()}>
              {(conversation) => (
                <ConversationRowRoot
                  id={hermesConversationKey(conversation)}
                  title={hermesTitle(conversation)}
                  kind="chat"
                  state="dormant"
                  active={
                    props.activeKey === hermesConversationKey(conversation)
                  }
                  onOpen={() => props.onOpen(conversation)}
                >
                  <ConversationRowStatus />
                  <ConversationRowTitle />
                  <span class="pointer-events-none relative max-w-[35%] shrink-0 truncate text-xs text-ink-extra-muted">
                    {hermesPlatformLabel(conversation.platform)}
                  </span>
                  <Show when={updatedMs(conversation)}>
                    {(at) => (
                      <ConversationRowTrailing
                        age={compactAge(at(), Date.now(), formatLocale())}
                      />
                    )}
                  </Show>
                </ConversationRowRoot>
              )}
            </For>
          </ViewSidebar.Nav>
        </CollapsibleSection.Content>
      </CollapsibleSection.Root>
    </Show>
  );
}
