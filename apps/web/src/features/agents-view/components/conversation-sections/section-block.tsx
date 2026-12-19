import { CollapsibleSection, ViewSidebar } from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import PencilIcon from '@icon/system/regular/pencil-simple.svg';
import { cn } from '@ui';
import { createMemo, createSignal, For, type JSX, Show } from 'solid-js';
import {
  type ConversationSectionRecord,
  conversationIdentity,
  SECTION_PAGE_SIZE,
} from '../../core/conversation-sections';
import type { AgentConversationEntity } from '../../core/recent-conversations';
import { conversationDropTarget } from './drag';

/** One user section: collapsible header with menu, rows, "Show more". */
export function ConversationSectionBlock(props: {
  section: ConversationSectionRecord;
  items: readonly AgentConversationEntity[];
  /** Identities in this section that are suggestions awaiting keep or undo. */
  suggested: ReadonlySet<string>;
  hasUnread: (item: AgentConversationEntity) => boolean;
  renderRow: (item: AgentConversationEntity) => JSX.Element;
  onOpenChange: (open: boolean) => void;
  onNewChat: () => void;
  onDropConversation: (identity: string) => void;
  onKeep: (identity: string) => void;
  onUndo: (identity: string) => void;
  menu: JSX.Element;
  phone?: boolean;
}) {
  const [expanded, setExpanded] = createSignal(false);
  const [over, setOver] = createSignal(false);
  const open = () => !props.section.collapsed;
  const shown = createMemo(() =>
    expanded() ? props.items : props.items.slice(0, SECTION_PAGE_SIZE)
  );
  const hidden = () => props.items.length - shown().length;
  const unread = () => props.items.some(props.hasUnread);
  const drop = conversationDropTarget(props.onDropConversation, setOver);

  return (
    <div
      data-conversation-section={props.section.id}
      data-drop-over={over() ? '' : undefined}
      class={cn(
        'min-w-0 shrink-0 rounded-lg transition-colors',
        over() && 'bg-accent/10 ring-1 ring-accent/40'
      )}
      {...drop}
    >
      <CollapsibleSection.Root open={open()} onOpenChange={props.onOpenChange}>
        <CollapsibleSection.Header>
          <CollapsibleSection.Trigger
            class="flex-1"
            aria-label={t(
              open()
                ? 'conversationSections.collapse'
                : 'conversationSections.expand',
              { name: props.section.name }
            )}
          >
            <span class="truncate">{props.section.name}</span>
            <Show when={!open() && unread()}>
              <span
                role="img"
                aria-label={t('conversationSections.hasUnread')}
                data-section-unread=""
                class="size-1.5 shrink-0 rounded-full bg-accent"
              />
            </Show>
            <CollapsibleSection.Indicator
              class={cn(props.phone && 'opacity-100')}
            />
          </CollapsibleSection.Trigger>
          <div
            class={cn(
              'flex shrink-0 items-center gap-0.5',
              !props.phone &&
                'opacity-0 transition-opacity group-hover/sidebar-section:opacity-100 focus-within:opacity-100'
            )}
          >
            <ViewSidebar.Control
              variant="ghost"
              size="icon-sm"
              aria-label={t('conversationSections.newChatIn', {
                name: props.section.name,
              })}
              tooltip={t('conversationSections.newChatIn', {
                name: props.section.name,
              })}
              data-section-new-chat=""
              onClick={props.onNewChat}
            >
              <PencilIcon class="size-3.5" />
            </ViewSidebar.Control>
            {props.menu}
          </div>
        </CollapsibleSection.Header>
        <CollapsibleSection.Content class="flex min-h-0 flex-col">
          <Show
            when={props.items.length > 0}
            fallback={
              <p class="px-(--sidebar-item-inset) py-1.5 text-xs text-ink-extra-muted">
                {over()
                  ? t('conversationSections.dropHere')
                  : t('conversationSections.emptySection')}
              </p>
            }
          >
            <For each={shown()}>
              {(item) => {
                const identity = () => conversationIdentity(item);
                return (
                  <div data-section-row={identity()}>
                    {props.renderRow(item)}
                    <Show when={props.suggested.has(identity())}>
                      <div
                        data-suggestion=""
                        class="flex items-center gap-2 px-(--sidebar-item-inset) pb-1 text-[11px] leading-4 text-ink-extra-muted"
                      >
                        <span class="min-w-0 flex-1 truncate">
                          {t('conversationSections.suggested', {
                            name: props.section.name,
                          })}
                        </span>
                        <button
                          type="button"
                          class="shrink-0 rounded px-1 font-medium text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                          onClick={() => props.onKeep(identity())}
                        >
                          {t('conversationSections.keep')}
                        </button>
                        <button
                          type="button"
                          data-suggestion-undo=""
                          class="shrink-0 rounded px-1 font-medium text-accent hover:underline focus-visible:outline-2 focus-visible:outline-accent"
                          onClick={() => props.onUndo(identity())}
                        >
                          {t('conversationSections.undo')}
                        </button>
                      </div>
                    </Show>
                  </div>
                );
              }}
            </For>
            <Show when={props.items.length > SECTION_PAGE_SIZE}>
              <button
                type="button"
                data-section-show-more=""
                class="h-7 w-full rounded-lg px-(--sidebar-item-inset) text-left text-xs text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
                onClick={() => setExpanded(!expanded())}
              >
                {expanded()
                  ? t('conversationSections.showLess')
                  : `${t('conversationSections.showMore')} (${hidden()})`}
              </button>
            </Show>
          </Show>
        </CollapsibleSection.Content>
      </CollapsibleSection.Root>
    </div>
  );
}
