import { TextShimmer } from '@app/features/block-agent/ui';
import { useSessionActivity } from '@core/agent-session/session-activity';
import { useUserId } from '@core/context/user';
import { openExternalUrl } from '@core/util/url';
import type { AgentSessionEntity } from '@entity';
import FilledSparkleIcon from '@icon/system/fill/sparkle-fill.svg?component-solid';
import RoutineIcon from '@icon/system/regular/clock-clockwise.svg';
import SparkleIcon from '@icon/system/regular/sparkle.svg';
import { children, type JSX, Show } from 'solid-js';
import { AgentSessionCodeDetails } from '../components/AgentSessionCodeDetails';
import {
  AgentSessionRow,
  AgentSessionStatusIndicator,
} from '../components/AgentSessionRow';
import { kindForHarness, modeForKind, systemBotKind } from '../core/agent-kind';
import { awaitsReply } from '../core/conversation-reply';
import { conversationStart } from '../core/conversation-start';
import { conversationState } from '../core/conversation-state';
import type { AgentsMode } from '../core/mode';
import { datedConversationTitle } from '../primitives/dated-title';
import { useMinuteNow } from '../primitives/minute-now';
import { conversationCodeDetails } from '../queries/conversation-code-details';

type Props = {
  entity: AgentSessionEntity;
  surface: 'home' | 'agents';
  /** The row button's id, for a list that points at its focused row. */
  domId?: string;
  active?: boolean;
  focused?: boolean;
  unread?: boolean;
  mode?: AgentsMode;
  onOpen?: (event: MouseEvent) => void;
  /** Takes the unread dot's place on hover, as a notification's Mark done. */
  hoverAction?: JSX.Element;
  /** One line: title, dot and start time only, no activity or repo line. */
  compact?: boolean;
};

/** Persisted list metadata stays fresh through the session update events. */
export function AgentSessionListItem(props: Props) {
  const mode = () =>
    props.entity.harness
      ? modeForKind(kindForHarness(props.entity.harness))
      : (props.mode ??
        modeForKind(systemBotKind(props.entity.botId) ?? 'agent'));
  const state = () =>
    conversationState(props.entity.status, props.entity.turnState);
  const failed = () => props.entity.turnState === 'failed';
  const hoverAction = children(() => props.hoverAction);
  const activity = useSessionActivity(() => props.entity.id);
  const summary = () => (state() === 'working' ? activity() : undefined);
  const details = () =>
    mode() === 'code' ? conversationCodeDetails(props.entity) : undefined;

  const now = useMinuteNow();
  const userId = useUserId();
  // A teammate's shared session waits for them: here it is blue when new.
  const highlighted = () =>
    userId() && props.entity.ownerId !== userId()
      ? !!props.unread
      : awaitsReply(props.entity, now());
  // The leading slot marks a failed turn; a blue title says the rest.
  const leadingDot = () => (failed() ? ('failed' as const) : undefined);
  const hideLeading = () => props.surface === 'agents';
  const codeStatusIndicator = () =>
    props.surface === 'agents' && mode() === 'code' ? (
      <AgentSessionStatusIndicator
        state={state()}
        unread={props.unread}
        failed={failed()}
        leadingDot
      />
    ) : undefined;
  const workStatusIndicator = () =>
    props.surface === 'agents' && (mode() !== 'code' || !details()) ? (
      <AgentSessionStatusIndicator
        state={state()}
        unread={props.unread}
        failed={failed()}
        leadingDot
      />
    ) : undefined;

  return (
    <AgentSessionRow
      id={props.entity.id}
      domId={props.domId}
      title={datedConversationTitle(props.entity)}
      kind={mode()}
      state={state()}
      failed={failed()}
      active={props.active}
      focused={props.focused}
      unread={props.unread}
      highlightTitle={highlighted()}
      leadingDot={leadingDot()}
      hideLeading={hideLeading()}
      onOpen={props.onOpen}
      hoverAction={hoverAction()}
      timestamp={conversationStart(props.entity.createdAt)?.time ?? ''}
      leading={
        <Show
          when={props.surface === 'home'}
          fallback={
            <AgentSessionStatusIndicator
              state={state()}
              unread={props.unread}
              failed={failed()}
              leadingDot
            />
          }
        >
          <Show when={mode() === 'code'} fallback={<SparkleIcon />}>
            <FilledSparkleIcon />
          </Show>
        </Show>
      }
      trailing={
        <>
          <Show when={props.entity.source === 'routine'}>
            <RoutineIcon
              aria-hidden={false}
              aria-label="Routine run"
              class="size-3.5 shrink-0 text-ink-extra-muted"
            />
          </Show>
          {/* Blocked on a permission or an answer: its own ringed dot. */}
          <Show when={state() === 'waiting'}>
            <AgentSessionStatusIndicator state="waiting" />
          </Show>
          {workStatusIndicator()}
        </>
      }
    >
      <Show when={!props.compact && summary()}>
        {(summary) => (
          <span class="block min-w-0 truncate text-xs text-ink-extra-muted">
            <TextShimmer text={summary()} active />
          </span>
        )}
      </Show>
      <Show when={!props.compact && details()}>
        {(details) => (
          <AgentSessionCodeDetails
            details={details()}
            statusIndicator={codeStatusIndicator()}
            onOpenPullRequest={() => {
              // PRs open on GitHub for now, not in the PR split.
              const url = details().pullRequest?.url;
              if (url) openExternalUrl(url);
            }}
          />
        )}
      </Show>
    </AgentSessionRow>
  );
}
