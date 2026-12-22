/** Top-aligned agent messages with end-following for overflowing transcripts. */
import { ScrollToBottomOverlay } from '@channel/Channel/ScrollToBottomOverlay';
import {
  ThreadList,
  type ThreadListNavigation,
  type ThreadListScrollState,
} from '@channel/Channel/ThreadList';
import { FloatRegions } from '@components/app/mobile/float-regions/float-region-state';
import { PullToRefresh } from '@components/app/mobile/PullToRefresh';
import { useSplitPanel } from '@components/app/split-layout/layoutUtils';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { cn } from '@ui';
import {
  createEffect,
  createMemo,
  createSignal,
  on,
  onCleanup,
  Show,
} from 'solid-js';
import { match } from 'ts-pattern';
import { RuntimeRefusalRow } from '../components/runtime-refusal-row';
import { SessionEventRow } from '../components/session-event-row';
import { useAgentSession } from '../context/AgentSessionContext';
import type { AgentMessageTarget } from '../core/search-location';
import { markTurns, minimapTurns } from '../core/transcript-minimap';
import { CHAT_COLUMN_CLASS } from '../primitives/chat-column';
import { isModelControlMessage } from '../state/control-message';
import { isLiveTurn, liveTurnMessage } from '../state/live-turn';
import { timelineNotifications } from '../state/session-notifications';
import { TranscriptMinimap } from '../ui/TranscriptMinimap';
import { WorkingLine } from '../ui/WorkingLine';
import { Message } from './AgentMessage';
import { ReplyToSelection } from './ReplyToSelection';

export function Transcript(props: {
  searchTarget?: AgentMessageTarget;
  /**
   * Room for what floats over the top of the thread. Messages rest below it,
   * scroll up behind it and fade out at the very top.
   */
  topClearance?: number;
  /** iQ's own thread: it picks its own model, so model changes are not lines. */
  hideModelLines?: boolean;
}) {
  const {
    messages: allMessages,
    metadata,
    quoteSelection,
    refreshSession,
    runtimeRefusal,
    sessionId,
    turn,
    userId,
  } = useAgentSession();
  // At most one turn runs, and the fold's `turn` is the one word on whether
  // it does - so which message shimmers is decided here, once, not by each
  // message from its own `stop` (see `state/live-turn`). A speculated stop
  // reads as `stopping`, which settles the live message before the log
  // closes it.
  const messages = () =>
    props.hideModelLines
      ? allMessages().filter((message) => !isModelControlMessage(message))
      : allMessages();
  const working = () => {
    const state = turn();
    return state === 'starting' || state === 'running' || state === 'blocked';
  };
  const liveTurn = () => liveTurnMessage(messages(), working());
  const initialTarget = props.searchTarget;
  const initialSessionId = sessionId();
  const splitPanel = useSplitPanel();
  const [transcriptEl, setTranscriptEl] = createSignal<HTMLDivElement>();
  const [scrollState, setScrollState] = createSignal<ThreadListScrollState>();
  const [navigation, setNavigation] = createSignal<ThreadListNavigation>();
  const [highlightedId, setHighlightedId] = createSignal<string>();

  // Object identity and array positions can change as the live fold reconciles.
  const messageById = createMemo(
    () =>
      new Map(
        messages().map((message) => [
          `${message.agentSessionId}:${message.key}`,
          message,
        ])
      )
  );
  // The turn is open and the agent has said nothing yet: the newest message
  // is the user's, so no agent row exists to carry the working line. One
  // extra row at the tail says the wait is work, not a stall - a prompt still
  // on the wire (`starting`) included.
  const workingKey = () => `${sessionId() ?? ''}:working`;
  const refusalKey = () => `${sessionId() ?? ''}:refusal`;
  const showsWorking = createMemo(() => {
    const state = turn();
    if (state !== 'starting' && state !== 'running') return false;
    const last = messages().at(-1);
    return last?.author.kind === 'user';
  });
  // What the wait is: the prompt still on the wire, or the agent at work.
  const workingLabel = () =>
    match(turn())
      .with('starting', () => 'Sending')
      .otherwise(() => 'Working');
  const eventsById = createMemo(
    () =>
      new Map(
        timelineNotifications(messages(), metadata()?.notifications ?? []).map(
          (event) => [`notification:${event.id}`, event]
        )
      )
  );
  const keys = createMemo(() => {
    const rows = [
      ...[...messageById()].map(([key, message]) => ({
        key,
        turn: message.turn,
        event: false,
      })),
      ...[...eventsById()].map(([key, event]) => ({
        key,
        turn: event.turn,
        event: true,
      })),
    ];
    rows.sort((a, b) => a.turn - b.turn || Number(b.event) - Number(a.event));
    return [
      ...rows.map((row) => row.key),
      ...(showsWorking() ? [workingKey()] : []),
      ...(runtimeRefusal() ? [refusalKey()] : []),
    ];
  });
  // Rows from the first to the last on screen: the minimap's current position.
  const onScreen = createMemo(() => {
    const range = scrollState()?.visibleRange;
    if (!range) return undefined;
    const rows = keys();
    const first = rows.indexOf(range.first);
    const last = rows.indexOf(range.last);
    if (first < 0 || last < first) return undefined;
    return new Set(rows.slice(first, last + 1));
  });
  const turns = createMemo(() => minimapTurns(messages()));
  const marks = createMemo(() => markTurns(turns(), onScreen()));
  let positionedTarget: AgentMessageTarget | undefined;
  // Navigation is an external effect. Wait for both log hydration and the
  // virtual list's layout; subsequent live folds must not repeat the jump.
  createEffect(
    on(
      [() => props.searchTarget, messageById, navigation, scrollState],
      ([target, byId, handle, state]) => {
        if (
          !target ||
          target === positionedTarget ||
          !handle ||
          !state?.didInitialScroll
        )
          return;
        const entry = [...byId].find(
          ([, message]) =>
            message.turn === target.messageTurn &&
            message.author.kind === target.author
        );
        if (!entry) return;
        // The ready notification can run within initial layout, before its
        // scroll-to-latest finishes. Navigate after that layout has committed.
        const frame = requestAnimationFrame(() => {
          if (!handle.scrollToMessage(entry[0])) return;
          positionedTarget = target;
          setHighlightedId(entry[0]);
        });
        onCleanup(() => cancelAnimationFrame(frame));
      }
    )
  );
  // Insets belong in virtual measurements, not CSS padding outside the sizer.
  // ThreadList preserves the end pin across keyboard/viewport and inset resizes.
  const insets = () => {
    const header = isTouchDevice() ? (splitPanel?.contentOffsetTop() ?? 0) : 0;
    return {
      start: Math.max(header, props.topClearance ?? 0) + 16,
      end: isTouchDevice() ? FloatRegions.hostHeight() : 0,
    };
  };

  // The thread's own scroller, once ThreadList has laid out. Pulled at its
  // very top it reads the log again; the messages stay on screen meanwhile.
  const pullScroller = () =>
    navigation()
      ? (transcriptEl()?.querySelector<HTMLElement>('[data-channel-scroll]') ??
        undefined)
      : undefined;

  return (
    <div
      class={cn(
        'relative flex-1 min-h-0',
        props.topClearance !== undefined &&
          '[mask-image:linear-gradient(to_bottom,transparent,black_5rem)] touch:[mask-image:none]'
      )}
      data-fades-at-top={props.topClearance !== undefined ? '' : undefined}
      ref={setTranscriptEl}
    >
      <ThreadList
        keys={keys}
        shortListAlign="start"
        // A reply streams below the tool rows and thoughts the reader opens.
        holdOnDisclosure
        initialPosition={
          initialTarget && initialSessionId
            ? {
                type: 'element',
                id: `${initialSessionId}:${initialTarget.messageTurn}:${initialTarget.author}`,
              }
            : { type: 'latest' }
        }
        insets={insets()}
        targetId={highlightedId()}
        onUserNavigation={() => setHighlightedId(undefined)}
        onReady={(handle) => {
          setNavigation(handle);
          return () => {
            setNavigation(undefined);
          };
        }}
        onScroll={(state) => setScrollState(state)}
      >
        {({ id }) => (
          <Show
            when={id !== workingKey()}
            fallback={
              <div class={`${CHAT_COLUMN_CLASS} mx-auto px-4 pb-4 min-w-0`}>
                <WorkingLine label={workingLabel()} />
              </div>
            }
          >
            <Show when={id === refusalKey() && runtimeRefusal()}>
              {(reason) => (
                <div class={`${CHAT_COLUMN_CLASS} mx-auto px-4 pb-4 min-w-0`}>
                  <RuntimeRefusalRow reason={reason()} />
                </div>
              )}
            </Show>
            <Show when={eventsById().get(id)}>
              {(event) => (
                <div class={`${CHAT_COLUMN_CLASS} mx-auto px-4 pb-2 min-w-0`}>
                  <SessionEventRow event={event()} viewerId={userId()} />
                </div>
              )}
            </Show>
            <Show when={messageById().get(id)}>
              {(message) => (
                <div
                  class={`${CHAT_COLUMN_CLASS} mx-auto px-4 pb-4 min-w-0 rounded-lg`}
                  classList={{ 'bg-accent/10': highlightedId() === id }}
                  data-search-target={
                    highlightedId() === id ? 'true' : undefined
                  }
                >
                  <Message
                    message={message()}
                    inFlight={isLiveTurn(message(), liveTurn())}
                  />
                </div>
              )}
            </Show>
          </Show>
        )}
      </ThreadList>
      <TranscriptMinimap
        marks={marks()}
        // Scroll only: setting `targetId` mid-session re-pins the list to the
        // end. The blue dash already shows where the reader is.
        onJump={(id) =>
          navigation()?.scrollToMessage(id, {
            align: 'start',
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)')
              .matches
              ? 'auto'
              : 'smooth',
          })
        }
      />
      <ScrollToBottomOverlay
        scrollState={scrollState}
        onScrollToBottom={(behavior) => {
          setHighlightedId(undefined);
          navigation()?.scrollToLatest(behavior);
        }}
      />
      {/* Rests where the first message does: below the header, past the
          fade at the top of iQ's thread. */}
      <PullToRefresh
        scrollContainer={pullScroller}
        onRefresh={refreshSession}
        spinnerTop={`${insets().start}px`}
      />
      <ReplyToSelection container={transcriptEl()} onReply={quoteSelection} />
    </div>
  );
}
