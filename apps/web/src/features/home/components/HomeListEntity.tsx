import { ViewSidebar } from '@app/components/view-shell';
import { awaitsReply } from '@app/features/agents-view/core/conversation-reply';
import { conversationStart } from '@app/features/agents-view/core/conversation-start';
import { datedConversationTitle } from '@app/features/agents-view/primitives/dated-title';
import { useMinuteNow } from '@app/features/agents-view/primitives/minute-now';
import { AgentSessionListItem } from '@app/features/agents-view/views/AgentSessionListItem';
import { ChannelMutedIndicator } from '@channel/components/ChannelMutedIndicator';
import { groupChatName, isNamedForPeople } from '@channel/group-chat-name';
import { useGlobalNotificationSource } from '@components/app/GlobalAppState';
import { useUserId } from '@core/context/user';
import { getDisplayName, tryMacroId } from '@core/user';
import { Entity, MaybeEntityRow } from '@entity';
import type { BaseListEntityProps } from '@entity/composed/list-entity/shared';
import { unreadFilterFn } from '@entity/utils/filter';
import {
  entityIsMentionsOnly,
  entityIsMuted,
} from '@entity/utils/notification';
import ArrowBendUpLeftIcon from '@icon/system/regular/arrow-bend-up-left.svg?component-solid';
import ChatTeardropIcon from '@icon/system/regular/chat-teardrop.svg?component-solid';
import UserPlusIcon from '@icon/system/regular/user-plus.svg?component-solid';
import { getDocumentCommentNotification } from '@notifications/document-comment-notification';
import { getNotificationAgentSender } from '@notifications/notification-sender';
import { getCalendarJoinRequestNotification } from '@notifications/row-notification';
import type { UnifiedNotification } from '@notifications/types';
import { getBotDisplayName } from '@queries/messages/message-sender';
import { cn, pressHandlers } from '@ui';
import { children, type JSX, Match, Show, Switch } from 'solid-js';
import { match } from 'ts-pattern';
import { HomeEntityIcon } from './HomeEntityIcon';

type HomeListEntityProps = BaseListEntityProps & {
  occurrenceKey: string;
  channelName?: string;
  /** Unread state the list already knows, such as an inbox row's. */
  unread?: boolean;
  /** Takes the unread dot's place on hover, as a notification's Mark done. */
  hoverAction?: JSX.Element;
  /**
   * A channel row that stands for one of its threads, as a notification
   * inbox row about a thread does: it reads as Home's thread row.
   */
  thread?: boolean;
  /** One line: the title, and a session's start time; no other details. */
  compact?: boolean;
};

/** One compact, single-line Home item; the list owns focus and activation. */
export function HomeListEntity(props: HomeListEntityProps) {
  const threadEntity = () =>
    props.entity.type === 'channel_thread' ||
    (props.thread && props.entity.type === 'channel')
      ? props.entity
      : undefined;
  // A document announcing a comment reads like a thread row: the
  // comment glyph, who did what, and where. Opening it lands on the comment.
  const commentNotification = () =>
    getDocumentCommentNotification(props.entity);
  // A calendar event someone asked to join says who asked, like a comment.
  const joinRequestNotification = () =>
    getCalendarJoinRequestNotification(props.entity);
  const unread = () => props.unread ?? unreadFilterFn(props.entity);
  // A chat with an agent is named and colored as a session row is.
  const now = useMinuteNow();
  const chat = () =>
    props.entity.type === 'chat' && !props.channelName
      ? props.entity
      : undefined;
  const highlighted = () => {
    const current = chat();
    return current ? awaitsReply(current, now()) : unread();
  };
  // Resolved once: each read of a JSX prop would build the button again.
  const hoverAction = children(() => props.hoverAction);
  const notificationSource = useGlobalNotificationSource();
  const muted = () =>
    entityIsMuted(notificationSource.mutedEntities(), props.entity);
  const mentionsOnly = () =>
    entityIsMentionsOnly(notificationSource.mutedEntities(), props.entity);

  return (
    <div class="soup-list-entity relative mx-(--sidebar-gutter) my-(--sidebar-row-gap)">
      <MaybeEntityRow
        entityId={props.occurrenceKey}
        config={props.entityRowConfig}
      >
        <Show
          when={props.entity.type === 'agent_session' && props.entity}
          fallback={
            <ViewSidebar.Item
              as="div"
              class="group/home-item relative"
              active={props.checked || props.highlighted}
              {...pressHandlers((event) => {
                event.preventDefault();
                props.onClick?.(event);
              })}
              data-home-item
            >
              <Switch fallback={<HomeEntityIcon entity={props.entity} />}>
                <Match when={threadEntity()}>
                  <ViewSidebar.Icon>
                    <ArrowBendUpLeftIcon class="size-4" />
                  </ViewSidebar.Icon>
                </Match>
                <Match when={commentNotification()}>
                  <ViewSidebar.Icon>
                    <ChatTeardropIcon class="size-4" />
                  </ViewSidebar.Icon>
                </Match>
                <Match when={joinRequestNotification()}>
                  <ViewSidebar.Icon>
                    <UserPlusIcon class="size-4" />
                  </ViewSidebar.Icon>
                </Match>
              </Switch>
              {/* An unread row, or a chat waiting for a reply, reads in Quewd
                  blue instead of a dot. */}
              <span
                class={cn(
                  'block min-w-0 flex-1 truncate font-normal',
                  highlighted() && 'text-accent'
                )}
              >
                <Switch
                  fallback={
                    <Show
                      when={props.channelName}
                      fallback={<Entity.Title entity={props.entity} />}
                    >
                      {props.channelName}
                    </Show>
                  }
                >
                  <Match when={threadEntity()}>
                    {(thread) => (
                      <HomeThreadTitle
                        entity={thread()}
                        channelName={props.channelName}
                      />
                    )}
                  </Match>
                  <Match when={chat()}>
                    {(current) => datedConversationTitle(current())}
                  </Match>
                  <Match
                    when={commentNotification() ?? joinRequestNotification()}
                  >
                    {(notification) => (
                      <HomeNotificationTitle
                        entity={props.entity}
                        notification={notification()}
                      />
                    )}
                  </Match>
                </Switch>
              </span>
              <ChannelMutedIndicator
                muted={muted()}
                mentionsOnly={mentionsOnly()}
                class="size-3.5"
              />
              <Show when={!props.compact || chat()}>
                <span
                  data-home-timestamp
                  // Every row shows its time, as the session rows do.
                  class="shrink-0 text-xs font-normal text-ink-extra-muted"
                >
                  <Show
                    when={chat() && conversationStart(chat()?.createdAt)}
                    fallback={
                      <Entity.Timestamp
                        entity={props.entity}
                        overrideTimeStamp={props.timestamp ?? undefined}
                      />
                    }
                  >
                    {(start) => start().time}
                  </Show>
                </span>
              </Show>
              <Show when={hoverAction()}>
                {/* The action stays in the tab order, shown while focused. */}
                <span
                  class={cn(
                    'flex size-5 shrink-0 items-center justify-center group-focus-within/home-item:flex group-hover/home-item:flex',
                    props.compact
                      ? 'hidden has-data-expanded:flex'
                      : 'invisible group-focus-within/home-item:visible group-hover/home-item:visible'
                  )}
                >
                  {hoverAction()}
                </span>
              </Show>
            </ViewSidebar.Item>
          }
        >
          {(session) => (
            <AgentSessionListItem
              entity={session()}
              surface="home"
              compact={props.compact}
              active={props.checked || props.highlighted}
              unread={unread()}
              hoverAction={hoverAction()}
              onOpen={(event) => {
                event.preventDefault();
                props.onClick?.(event);
              }}
            />
          )}
        </Show>
      </MaybeEntityRow>
    </div>
  );
}

function HomeThreadTitle(
  props: Pick<HomeListEntityProps, 'entity' | 'channelName'>
) {
  const currentUserId = useUserId();
  const sender = () => {
    const entity = props.entity;
    const notification = entity.notifications?.()?.[0];
    if (notification) {
      // The row's scoped notifications also include document mentions and
      // reactions; none should fall back to the thread's original author.
      const content = notification.notification_metadata.content;
      return {
        id: notification.sender_id,
        displayName:
          'senderDisplayName' in content
            ? content.senderDisplayName
            : undefined,
        details: undefined,
      };
    }
    if (entity.type !== 'channel_thread') return undefined;
    return {
      id: entity.senderId,
      displayName: undefined,
      details: entity.sender,
    };
  };
  const senderLabel = () => {
    const value = sender();
    if (!value) return 'Someone';
    if (!value.id) return value.displayName?.trim() || 'Someone';
    if (value.id === currentUserId()) return 'You';
    return (
      getBotDisplayName(value.id, value.details) ||
      getDisplayName(tryMacroId(value.id), { emailFallback: 'local-part' }) ||
      value.details?.name ||
      'Someone'
    );
  };
  // Channels go by "#name"; a DM, or a group chat named for its people, by
  // those people.
  const location = () => {
    const name = (props.channelName || props.entity.name).replace(/^#/, '');
    const channelType =
      'channelType' in props.entity ? props.entity.channelType : undefined;
    if (channelType === 'direct_message') return name;
    if (channelType === 'private' && isNamedForPeople(name)) {
      return groupChatName(name);
    }
    return `#${name}`;
  };
  return (
    <span class="flex min-w-0 items-center">
      <span class="max-w-1/2 truncate">{senderLabel()}</span>
      <span class="shrink-0 whitespace-pre"> in </span>
      <span class="min-w-0 truncate">{location()}</span>
    </span>
  );
}

function HomeNotificationTitle(props: {
  entity: HomeListEntityProps['entity'];
  notification: UnifiedNotification;
}) {
  const sender = () => {
    const senderId = props.notification.sender_id;
    if (senderId) {
      return (
        getDisplayName(tryMacroId(senderId), { emailFallback: 'local-part' }) ||
        'Someone'
      );
    }
    return getNotificationAgentSender(props.notification)?.name ?? 'Someone';
  };
  const action = () =>
    match(props.notification.notification_metadata.tag)
      .with('mentioned_in_document_comment', () => ' mentioned you on ')
      .with('replied_to_document_comment_thread', () => ' replied on ')
      .with('calendar_event_join_request', () => ' asked to join ')
      .otherwise(() => ' commented on ');
  return (
    <span class="flex min-w-0 items-center">
      <span class="max-w-1/2 shrink-0 truncate">{sender()}</span>
      <span class="shrink-0 whitespace-pre">{action()}</span>
      <span class="min-w-0 truncate">
        <Entity.Title entity={props.entity} />
      </span>
    </span>
  );
}
