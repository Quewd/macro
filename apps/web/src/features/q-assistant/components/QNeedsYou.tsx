import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import { useSplitPanel } from '@components/app/split-layout/layoutUtils';
import { fireAndForget } from '@core/util/fireAndForget';
import ChatBubbleIcon from '@icon/system/fill/chat-fill.svg';
import { openNotification } from '@notifications/notification-navigation';
import type { NotificationSource } from '@notifications/notification-source';
import type { UnifiedNotification } from '@notifications/types';
import { Dropdown } from '@ui';
import { createMemo, For, Show } from 'solid-js';
import { match } from 'ts-pattern';
import {
  buildNeedsYou,
  type NeedsYouGroup,
  type NeedsYouKind,
} from '../core/needs-you';

const ITEMS_PER_GROUP = 3;

function kindLabel(kind: NeedsYouKind): string {
  return match(kind)
    .with('mentions', () => t('qAssistant.mentions'))
    .with('messages', () => t('qAssistant.messages'))
    .with('email', () => t('qAssistant.email'))
    .with('tasks', () => t('qAssistant.tasks'))
    .exhaustive();
}

/**
 * iQ's word bubble: shown beside iQ only when something needs the person, with
 * how many. It opens the list (unread mentions, messages, email and tasks from
 * the notifications the app already has), each item opening its own thread.
 */
export function QNeedsYou(props: { notificationSource: NotificationSource }) {
  const panel = useSplitPanel();
  const groups = createMemo(() =>
    buildNeedsYou(props.notificationSource.notifications())
  );
  const total = () => groups().reduce((sum, group) => sum + group.count, 0);

  const open = async (notification: UnifiedNotification) => {
    const splitManager = globalSplitManager();
    if (!splitManager) return;
    await openNotification(
      notification,
      splitManager,
      false,
      undefined,
      panel?.handle
    );
    await props.notificationSource.markAsRead(notification);
  };

  return (
    <Show when={total() > 0}>
      <Dropdown>
        <Dropdown.Trigger
          variant="ghost"
          size="icon-sm"
          data-q-needs-you=""
          aria-label={`${t('qAssistant.needsYou')}: ${total()}`}
          class="pointer-events-auto absolute top-0 left-full rounded-full text-ink"
        >
          <span class="relative inline-flex">
            <ChatBubbleIcon class="size-6 text-accent" />
            <span class="absolute inset-0 flex items-center justify-center pb-px text-[10px] font-semibold leading-none tabular-nums text-panel">
              {total() > 9 ? '9+' : total()}
            </span>
          </span>
        </Dropdown.Trigger>
        <Dropdown.Content class="w-72 max-w-[calc(100vw-1rem)]">
          <For each={groups()}>
            {(group: NeedsYouGroup<UnifiedNotification>) => (
              <Dropdown.Group data-q-needs-you-group={group.kind}>
                <Dropdown.GroupLabel>
                  {kindLabel(group.kind)} {group.count}
                </Dropdown.GroupLabel>
                <For each={group.items.slice(0, ITEMS_PER_GROUP)}>
                  {(item) => (
                    <Dropdown.Item
                      data-q-needs-you-item=""
                      onSelect={() =>
                        fireAndForget(
                          open(item.notification),
                          'q-needs-you-open'
                        )
                      }
                    >
                      <span class="truncate">
                        {item.label ?? kindLabel(item.kind)}
                      </span>
                    </Dropdown.Item>
                  )}
                </For>
                <Show when={group.count > ITEMS_PER_GROUP}>
                  <div class="px-2 py-1 text-xs text-ink-muted">
                    {t('qAssistant.more', {
                      count: group.count - ITEMS_PER_GROUP,
                    })}
                  </div>
                </Show>
              </Dropdown.Group>
            )}
          </For>
        </Dropdown.Content>
      </Dropdown>
    </Show>
  );
}
