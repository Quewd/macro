import { ViewSidebar } from '@app/components/view-shell';
import { cn, pressHandlers } from '@ui';
import { children, type JSX, Show } from 'solid-js';
import {
  type ConversationState,
  conversationStateLabel,
} from '../core/conversation-state';

/** Shared row geometry; the host supplies the Home icon or Agents status. */
export function AgentSessionRow(props: {
  id: string;
  /** The row button's id, for a list that points at its focused row. */
  domId?: string;
  title: string;
  kind: 'chat' | 'code';
  state: ConversationState;
  leading: JSX.Element;
  trailing?: JSX.Element;
  /** Shown at the row's end on hover, above the row's own button. */
  hoverAction?: JSX.Element;
  timestamp: string;
  unread?: boolean;
  /** Draws the title in Quewd blue: the chat spoke last and waits for a reply. */
  highlightTitle?: boolean;
  failed?: boolean;
  active?: boolean;
  /** The list's keyboard focus, which is not DOM focus. */
  focused?: boolean;
  /** The row's dot, in its leading slot: failed (red) or unread (blue). */
  leadingDot?: 'unread' | 'failed';
  /** When true, hides the leading icon slot to save horizontal space. */
  hideLeading?: boolean;
  children?: JSX.Element;
  onOpen?: (event: MouseEvent) => void;
}) {
  const metadata = children(() => props.children);
  // A closed <Show> resolves to an empty slot, not to no child, so count only
  // what renders: otherwise a row with nothing under its title is drawn two
  // lines tall with a blank second line.
  const hasMetadata = () =>
    metadata
      .toArray()
      .some((node) => node != null && node !== false && node !== '');
  const hoverAction = children(() => props.hoverAction);
  return (
    <ViewSidebar.Item
      as="div"
      active={props.active}
      // Every list shows unread and failed in the leading slot.
      unread={props.leadingDot === 'unread'}
      failed={props.leadingDot === 'failed'}
      class={cn(
        // The row's light grey (white when selected) comes from the Item.
        'group/agent-session relative',
        props.focused && !props.active && 'not-touch:row-plate',
        hasMetadata() && 'h-auto min-h-12 items-start py-1.5 touch:h-auto'
      )}
      data-agent-session-row={props.id}
      data-kind={props.kind}
      data-session-state={props.state}
    >
      <button
        id={props.domId}
        type="button"
        class="absolute inset-0 rounded-[var(--radius-control,10px)] outline-none focus-visible:outline-2 focus-visible:outline-accent"
        aria-label={props.title}
        aria-description={[
          props.failed
            ? 'Last turn failed'
            : conversationStateLabel(props.state),
          props.unread ? 'Unread' : undefined,
        ]
          .filter(Boolean)
          .join(' · ')}
        aria-current={props.active ? 'page' : undefined}
        {...pressHandlers((event) => props.onOpen?.(event))}
      />
      <Show when={!props.hideLeading}>
        <ViewSidebar.Icon class="pointer-events-none relative text-ink-muted">
          {props.leading}
        </ViewSidebar.Icon>
      </Show>
      <span class="pointer-events-none relative min-w-0 flex-1">
        <span class="flex min-w-0 items-center gap-2">
          <span
            class={cn(
              'min-w-0 flex-1 truncate',
              props.highlightTitle && 'text-accent'
            )}
          >
            {props.title}
          </span>
          {props.trailing}
          <Show when={props.timestamp}>
            <span class="shrink-0 text-xs text-ink-extra-muted tabular-nums">
              {props.timestamp}
            </span>
          </Show>
        </span>
        {metadata()}
      </span>
      <Show when={hoverAction()}>
        <span class="relative hidden shrink-0 group-hover/agent-session:flex has-data-expanded:flex">
          {hoverAction()}
        </span>
      </Show>
    </ViewSidebar.Item>
  );
}

/** One dot combines turn failure, activity, and unread state. */
export function AgentSessionStatusIndicator(props: {
  state: ConversationState;
  unread?: boolean;
  failed?: boolean;
  /** The row already shows its dot in the leading slot: draw only motion. */
  leadingDot?: boolean;
}) {
  return (
    <Show
      when={
        props.state === 'starting' ||
        props.state === 'working' ||
        (!props.leadingDot &&
          (props.state === 'waiting' || props.failed || props.unread))
      }
    >
      <span
        data-agent-status-indicator
        aria-label={props.unread && !props.leadingDot ? 'Unread' : undefined}
        class={cn(
          'shrink-0 rounded-full',
          props.failed && 'size-1.5 bg-failure',
          // One blue, three shapes: Needs you is a ringed dot, Working a
          // spinner, Unread a small dot.
          !props.failed &&
            (props.state === 'waiting'
              ? 'size-1.5 bg-accent ring-2 ring-accent/30'
              : props.state === 'starting' || props.state === 'working'
                ? 'size-2 border-[1.5px] border-accent border-t-transparent motion-safe:animate-spin'
                : 'size-1.5 bg-accent')
        )}
      />
    </Show>
  );
}
