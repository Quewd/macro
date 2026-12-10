import { t } from '@app/lib/i18n';
import { globalSplitManager } from '@app/signal/splitLayout';
import { useSplitPanel } from '@components/app/split-layout/layoutUtils';
import { fireAndForget } from '@core/util/fireAndForget';
import { openNotification } from '@notifications/notification-navigation';
import type { NotificationSource } from '@notifications/notification-source';
import type { UnifiedNotification } from '@notifications/types';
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
 * Q's "needs you" summary above its thread: unread mentions, messages, email
 * and tasks from the notifications the app already has, each item opening
 * its own thread. Orders are not in this app yet, so they say so.
 */
export function QNeedsYou(props: { notificationSource: NotificationSource }) {
  const panel = useSplitPanel();
  const groups = createMemo(() =>
    buildNeedsYou(props.notificationSource.notifications())
  );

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
    <section
      data-q-needs-you=""
      aria-label={t('qAssistant.needsYou')}
      class="macro-message-width mx-auto mt-3 w-full shrink-0 px-4 touch:mt-0 touch:px-(--mobile-chrome-gutter) touch:pt-[calc(var(--mobile-content-inset-top,0px)+0.5rem)]"
    >
      <div class="rounded-xl border border-edge-muted bg-panel px-3 py-2.5">
        <div class="mb-1.5 text-xs font-medium uppercase tracking-wide text-ink-muted">
          {t('qAssistant.needsYou')}
        </div>
        <Show
          when={groups().length > 0}
          fallback={
            <div class="py-1 text-sm text-ink-muted">
              {t('qAssistant.needsYouClear')}
            </div>
          }
        >
          <div class="flex flex-col gap-2">
            <For each={groups()}>
              {(group: NeedsYouGroup<UnifiedNotification>) => (
                <div data-q-needs-you-group={group.kind}>
                  <div class="flex items-center gap-2 text-sm text-ink">
                    <span class="font-medium">{kindLabel(group.kind)}</span>
                    <span class="rounded-full bg-ink/8 px-1.5 text-xs text-ink-muted tabular-nums">
                      {group.count}
                    </span>
                  </div>
                  <ul class="mt-0.5 flex flex-col">
                    <For each={group.items.slice(0, ITEMS_PER_GROUP)}>
                      {(item) => (
                        <li>
                          <button
                            type="button"
                            data-q-needs-you-item=""
                            class="w-full truncate rounded-md px-1.5 py-0.5 text-left text-sm text-ink-muted hover:bg-ink/6 hover:text-ink"
                            onClick={() =>
                              fireAndForget(
                                open(item.notification),
                                'q-needs-you-open'
                              )
                            }
                          >
                            {item.label ?? kindLabel(item.kind)}
                          </button>
                        </li>
                      )}
                    </For>
                  </ul>
                  <Show when={group.count > ITEMS_PER_GROUP}>
                    <div class="px-1.5 text-xs text-ink-muted">
                      {t('qAssistant.more', {
                        count: group.count - ITEMS_PER_GROUP,
                      })}
                    </div>
                  </Show>
                </div>
              )}
            </For>
            <div
              data-q-needs-you-group="orders"
              class="flex items-center gap-2 text-sm"
            >
              <span class="font-medium text-ink">{t('qAssistant.orders')}</span>
              <span class="text-xs text-ink-muted">
                {t('qAssistant.ordersUnavailable')}
              </span>
            </div>
          </div>
        </Show>
      </div>
    </section>
  );
}
