import { AgentChangesProvider } from '@app/features/changes/agent-session-changes';
import {
  ChangesHandoff,
  ChangesSplit,
  ReviewNotesDock,
} from '@app/features/changes/changes';
import { useBlockEntityCommands } from '@app/features/next-soup/actions';
import {
  Q_HERO_BELOW_HEADER,
  Q_HERO_CLEARANCE,
  QHero,
} from '@app/features/q-assistant/components/QHero';
import { QNeedsYou } from '@app/features/q-assistant/components/QNeedsYou';
import { setPickerOpen } from '@app/features/q-assistant/iq/composer-activity';
import { IQTop } from '@app/features/q-assistant/iq/IQTop';
import {
  qModelToApply,
  qPoweredByModel,
} from '@app/features/q-assistant/primitives/q-model';
import { isQThread } from '@app/features/q-assistant/primitives/q-thread';
import { useFeatureFlag } from '@app/lib/analytics/posthog';
import { t } from '@app/lib/i18n';
import type { BlockTool } from '@components/app/block-tool';
import { useGlobalNotificationSource } from '@components/app/GlobalAppState';
import { FloatRegion } from '@components/app/mobile/float-regions/FloatRegion';
import { SidePanel, useSidePanel } from '@components/app/side-panel';
import {
  IQOutlineIcon,
  QuewdWordmark,
} from '@components/app/sidebar-next/quewd-icons';
import { SplitPanelContext } from '@components/app/split-layout/context';
import { useSplitLayout } from '@components/app/split-layout/layout';
import {
  useCanAutofocusSplitContent,
  useSplitPanel,
} from '@components/app/split-layout/layoutUtils';
import {
  canOpenInNewTab,
  openInNewTab,
} from '@components/app/tab-layout/open-in-new-tab';
import { useNavigatedFromJK } from '@components/app/useNavigatedFromJK';
import { useHasPaidAccess } from '@core/auth/license';
import { useBlockId } from '@core/block';
import { ProviderIcon } from '@core/component/AI/component/ProviderIcon';
import { modelLabel } from '@core/component/AI/constant/model-label';
import { LoadErrorPanel } from '@core/component/EntityLoadGate';
import { StaticMarkdownContext } from '@core/component/LexicalMarkdown/component/core/StaticMarkdown';
import { toast } from '@core/component/Toast/Toast';
import { enableAgentSessionActivity } from '@core/constant/featureFlags';
import { useSettingsState } from '@core/constant/SettingsState';
import { useUserId } from '@core/context/user';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { nativeNetworkStatus } from '@core/mobile/native-network-status';
import { createMethodRegistration } from '@core/orchestrator';
import { blockHandleSignal } from '@core/signal/load';
import { fireAndForget } from '@core/util/fireAndForget';
import { buildSimpleEntityUrl } from '@core/util/url';
import ClockCounterClockwiseIcon from '@icon/system/regular/clock-counter-clockwise.svg';
import PauseIcon from '@icon/system/regular/pause.svg';
import SmileyIcon from '@icon/system/regular/smiley.svg';
import type { NotificationSource } from '@notifications/notification-source';
import type { AgentSessionResponse } from '@service-agent-harness/generated/schemas';
import { isSessionArchived } from '@service-agent-harness/session-archive';
import { useSearchParams } from '@solidjs/router';
import { EmptyStatePanel } from '@ui';
import {
  OpenExternalIcon as ArrowSquareOutIcon,
  SettingsIcon as GearSixIcon,
} from '@ui/icons';
import {
  type Accessor,
  createEffect,
  createSignal,
  on,
  type ParentProps,
  Show,
  untrack,
  useContext,
} from 'solid-js';
import { AgentSessionProvider } from '../agent-session-provider';
import { useAgentSession } from '../context/AgentSessionContext';
import { parseAgentMessageTarget } from '../core/search-location';
import { CHAT_COLUMN_CLASS } from '../primitives/chat-column';
import { createAgentRouteTarget } from '../primitives/create-agent-route-target';
import {
  createPaneFileDrop,
  PANE_DROP_HINT,
} from '../primitives/create-pane-file-drop';
import { AgentSessionHeader } from '../views/agent-session-header';
import { MobileAgentSessionHeader } from '../views/mobile/redesigned-session-header/redesigned-session-header';
import { AgentComposer } from './AgentComposer';
import { AgentComposerRegion } from './AgentComposerRegion';
import { AgentConnections } from './AgentConnections';
import { AgentPreviewBanner } from './AgentPreviewBanner';
import { AgentSessionReadMarker } from './AgentSessionReadMarker';
import { ArchivedSessionFooter } from './ArchivedSessionFooter';
import { useAgentSessionHeader } from './agent-session-header';
import { MergedChatsNotice } from './MergedChatsNotice';
import { QThreadWelcome } from './q-thread-welcome';
import { StaleRuntimeCredentialNotice } from './StaleRuntimeCredentialNotice';
import { AgentSidePanelSections } from './sidepanel/AgentSidePanelSections';
import { Transcript } from './Transcript';

/**
 * Q.'s own actions, wired to what the block already does: Settings > Agents in
 * the title bar, then Open in new window and Pause in its ⋯ menu. Activity is
 * the title bar's side panel toggle, so it is not repeated.
 */
function useQThreadActions(): { settings: BlockTool; menu: BlockTool[] } {
  const { sessionId, turn, issue, metadata } = useAgentSession();
  const hasPaidAccess = useHasPaidAccess();
  const sidePanel = useSidePanel();
  // A model the person chose (or their own Claude or ChatGPT) stays theirs,
  // named quietly here; iQ's own pick is not shown.
  const poweredBy = () => qPoweredByModel(metadata()?.model, hasPaidAccess());
  const { openSettings } = useSettingsState();
  const { openWithSplit } = useSplitLayout();
  const running = () => {
    const state = turn();
    return state === 'starting' || state === 'running' || state === 'blocked';
  };
  const openInNewWindow = () => {
    const id = sessionId();
    if (!id) return;
    const content = { type: 'agent' as const, id };
    if (canOpenInNewTab()) {
      openInNewTab(() =>
        openWithSplit(content, { allowDuplicate: true, activate: true })
      );
      return;
    }
    window.open(buildSimpleEntityUrl(content), '_blank', 'noopener');
  };
  const pause = async () => {
    const result = await issue({ type: 'stop' });
    if (result?.isErr()) toast.failure(t('qAssistant.pauseFailed'));
  };
  return {
    settings: {
      label: () => t('qAssistant.settings'),
      icon: GearSixIcon,
      action: () => openSettings('Agents'),
    },
    menu: [
      {
        label: () => t('qAssistant.customize'),
        icon: SmileyIcon,
        action: () => setPickerOpen(true),
      },
      {
        label: () => t('qAssistant.openInNewWindow'),
        icon: ArrowSquareOutIcon,
        action: openInNewWindow,
      },
      {
        label: () => t('qAssistant.pause'),
        icon: PauseIcon,
        action: () => fireAndForget(pause(), 'q-pause'),
        condition: running,
      },
      // On a phone the header's ⋯ holds what its ⓘ opened.
      {
        label: () => t('qAssistant.activity'),
        icon: ClockCounterClockwiseIcon,
        action: () => sidePanel?.toggle(),
        condition: () => isTouchDevice() && !!sidePanel?.hasSections(),
      },
      {
        label: () =>
          t('qAssistant.poweredBy', { model: modelLabel(poweredBy() ?? '') }),
        icon: () => (
          <ProviderIcon model={poweredBy()} class="size-4 shrink-0" />
        ),
        action: () => {},
        condition: () => poweredBy() !== undefined,
      },
    ],
  };
}

/** Moves Q.'s thread off the old default model once; see `qModelToApply`. */
function useQDefaultModel(qThread: Accessor<boolean>) {
  const { sessionId, metadata, selectModel } = useAgentSession();
  const hasPaidAccess = useHasPaidAccess();
  createEffect(() => {
    const id = sessionId();
    const model = metadata()?.model;
    if (!qThread() || !id || !model) return;
    const next = untrack(() => qModelToApply(id, model, hasPaidAccess()));
    if (next) fireAndForget(selectModel(next), 'q-default-model');
  });
}

/** The session's header state, then the one device switch. */
function AgentBlockHeader(props: {
  session: Accessor<AgentSessionResponse | undefined>;
  title: Accessor<string | undefined>;
  /** quewd's own thread: named quewd, drawn as the wordmark. */
  qThread: Accessor<boolean>;
}) {
  const header = useAgentSessionHeader({
    session: props.session,
    title: props.title,
    fixedTitle: () => (props.qThread() ? t('nav.quewAgent') : undefined),
  });
  const mark = () =>
    props.qThread() ? (
      <span class="inline-flex items-center gap-1.5">
        <IQOutlineIcon class="size-4 shrink-0 text-ink" />
        <QuewdWordmark word="iQ" class="text-[15px]" />
      </span>
    ) : undefined;
  // iQ's icon and wordmark stand alone; the swirl is quewd's, the model icon is not shown.
  const icon = () => (props.qThread() ? false : undefined);
  const q = useQThreadActions();
  useQDefaultModel(props.qThread);
  const qTools = () => (props.qThread() ? q : undefined);
  useBlockEntityCommands({ resolveEntity: header.entity });

  return (
    <Show
      when={isTouchDevice()}
      fallback={
        <AgentSessionHeader
          session={props.session()}
          header={header}
          titleMark={mark()}
          titleIcon={icon()}
          qActions={qTools()}
        />
      }
    >
      <MobileAgentSessionHeader
        session={props.session()}
        header={header}
        titleMark={mark()}
        titleIcon={icon()}
        qActions={qTools()}
      />
    </Show>
  );
}

function AgentPanelClearance(
  props: ParentProps<{
    class: string;
    enabled: boolean;
    holdsPrompts?: boolean;
  }>
) {
  const sidePanel = useSidePanel();
  return (
    <div
      class={props.class}
      data-holds-prompts={props.holdsPrompts ? '' : undefined}
      style={{
        '--details-clearance': `${props.enabled && sidePanel?.isOpen() && !isTouchDevice() ? SidePanel.FLOATING_CLEARANCE_PX : 0}px`,
      }}
    >
      {props.children}
    </div>
  );
}

function AgentBlockContent(props: {
  active: boolean;
  notificationSource: NotificationSource;
}) {
  const [params] = useSearchParams();
  const routeTarget = createAgentRouteTarget();
  const [searchTarget, setSearchTarget] = createSignal(
    routeTarget() ?? parseAgentMessageTarget(params)
  );
  let routeOwnsTarget = Boolean(routeTarget());
  createEffect(
    on(
      routeTarget,
      (target) => {
        if (target || routeOwnsTarget) {
          routeOwnsTarget = Boolean(target);
          setSearchTarget(target);
        }
      },
      { defer: true }
    )
  );
  createMethodRegistration(blockHandleSignal.get, {
    goToLocationFromParams: (params: Record<string, unknown>) => {
      const target = parseAgentMessageTarget(params);
      if (target) {
        routeOwnsTarget = false;
        setSearchTarget(target);
      }
    },
  });
  const {
    session,
    sessionId,
    metadata,
    accessDenied,
    loadFailed,
    loadRetryable,
    pending,
    retryLoad,
    startupError,
    retryStartup,
  } = useAgentSession();
  const userId = useUserId();
  const blockId = useBlockId();
  // Q's own thread: known from the block's id before the session loads.
  const qThread = () => isQThread(userId(), sessionId() ?? blockId);
  // Files dropped anywhere on the chat go through the composer's own
  // attachment path; the composer registers it while it is mounted.
  let dropFiles: ((files: File[]) => void) | undefined;
  const paneDrop = createPaneFileDrop({
    enabled: () =>
      dropFiles !== undefined &&
      !isSessionArchived(session()) &&
      session()?.canEdit !== false,
    onFiles: (files) => dropFiles?.(files),
  });
  const canAutofocusSplitContent = useCanAutofocusSplitContent();
  const { navigatedFromJK } = useNavigatedFromJK();
  const activityFlag = useFeatureFlag(enableAgentSessionActivity);
  const persistentFloating = () => activityFlag().enabled;
  // The thread starts below iQ and its name: on a phone iQ sits on the title
  // bar's row, so that is the bar plus the part of iQ below it.
  const splitPanel = useSplitPanel();
  const heroClearance = () =>
    isTouchDevice()
      ? Math.max(
          (splitPanel?.contentOffsetTop() ?? 0) + Q_HERO_BELOW_HEADER,
          Q_HERO_CLEARANCE
        )
      : Q_HERO_CLEARANCE;

  // Nothing loaded and no way forward: the load failed outright, or the
  // device is offline and the pending load cannot complete until
  // connectivity returns (that one resumes by itself, so no Retry). Gating
  // the whole block — like the other entity blocks — keeps the composer and
  // header from rendering against a session that never loaded.
  const loadUnavailable = () =>
    loadFailed() ||
    (nativeNetworkStatus() === 'offline' && !session() && !pending());

  return (
    <Show
      when={!loadUnavailable()}
      fallback={
        <Show
          when={startupError()}
          fallback={
            <Show
              when={accessDenied()}
              fallback={
                <LoadErrorPanel
                  title="Couldn’t load this chat"
                  onRetry={loadRetryable() ? retryLoad : undefined}
                />
              }
            >
              <EmptyStatePanel
                centered
                title="You don't have access to this agent session"
                description="Ask a participant to share it with you."
              />
            </Show>
          }
        >
          {(error) => (
            <EmptyStatePanel
              centered
              title="Couldn’t start this agent"
              description={error()}
              primaryAction={
                retryStartup()
                  ? { label: 'Retry', onClick: () => retryStartup()?.() }
                  : undefined
              }
            />
          )}
        </Show>
      }
    >
      {/* One shared static-markdown editor for every text part, rather than
          one per part — the same scoping the channel does around its message
          tree. */}
      <StaticMarkdownContext>
        <AgentSessionReadMarker
          sessionId={session() ? sessionId() : undefined}
          active={props.active}
          notificationSource={props.notificationSource}
        />
        <div
          class="relative size-full overflow-hidden flex @container/agent-session"
          style={{
            '--content-behind-header':
              qThread() && !isTouchDevice()
                ? 'var(--split-header-height, 0px)'
                : undefined,
          }}
          data-chat-pane
          onDragEnter={paneDrop.handlers.onDragEnter}
          onDragOver={paneDrop.handlers.onDragOver}
          onDragLeave={paneDrop.handlers.onDragLeave}
          onDrop={paneDrop.handlers.onDrop}
        >
          <Show when={paneDrop.isDraggedOver()}>
            <div
              data-chat-drop-overlay
              class="pointer-events-none absolute inset-2 z-50 flex items-center justify-center rounded-2xl border-2 border-dashed border-accent bg-panel/80 text-sm font-medium text-ink"
            >
              {PANE_DROP_HINT}
            </div>
          </Show>
          {/* Collapsed by default, like the other conversation-shaped blocks —
            the transcript wants the width; `]` or the header button opens it. */}
          <SidePanel.Layout
            defaultOpen={false}
            persistKey="agent"
            floating
            headerToggle={false}
          >
            <AgentSidePanelSections />
            <AgentBlockHeader
              session={session}
              qThread={qThread}
              title={() =>
                qThread()
                  ? t('nav.quewAgent')
                  : (metadata()?.title ?? undefined)
              }
            />
            <AgentPreviewBanner />
            {/* The Changes pane opens beside the transcript; closed, the
                transcript keeps the whole width. */}
            <ChangesSplit>
              {/* iQ floats at the very top of its own thread, over the title
                  bar; the messages scroll up behind it. */}
              <Show when={qThread()}>
                <QHero
                  mark={
                    <IQTop>
                      <QNeedsYou
                        notificationSource={props.notificationSource}
                      />
                    </IQTop>
                  }
                />
              </Show>
              <AgentPanelClearance
                enabled={persistentFloating()}
                class="flex min-h-0 flex-1 @min-[900px]/agent-session:pr-(--details-clearance)"
              >
                <AgentConnections>
                  <Show
                    when={qThread()}
                    fallback={<Transcript searchTarget={searchTarget()} />}
                  >
                    <QThreadWelcome topClearance={heroClearance()}>
                      <Transcript
                        searchTarget={searchTarget()}
                        topClearance={heroClearance()}
                        hideModelLines
                      />
                    </QThreadWelcome>
                  </Show>
                </AgentConnections>
              </AgentPanelClearance>
              {/* The mobile composer owns the bottom accessory; the session
                  suppresses app navigation while retaining safe-area padding. */}
              <AgentComposerRegion>
                {/* Home/chat: re-enable pointer events on the accessory
                    contribution — the float host is pointer-transparent. */}
                {/* pb matches ChannelInputContainer so the composer sits at
                    the same height as the channel input, and like it holds
                    the corner prompt while inline on desktop. */}
                <AgentPanelClearance
                  enabled={persistentFloating()}
                  holdsPrompts={!isTouchDevice()}
                  class="flex w-full justify-center shrink-0 px-4 pb-2.5 pointer-events-auto touch:px-(--mobile-chrome-gutter) touch:pb-0 @min-[900px]/agent-session:pr-(--details-clearance)"
                >
                  <div
                    class={`${CHAT_COLUMN_CLASS} mx-auto flex flex-col gap-2`}
                  >
                    <Show
                      when={!isSessionArchived(session())}
                      fallback={
                        <Show when={session()}>
                          {(current) => (
                            <ArchivedSessionFooter session={current()} />
                          )}
                        </Show>
                      }
                    >
                      <ChangesHandoff />
                      <ReviewNotesDock />
                      <MergedChatsNotice session={session()} />
                      <StaleRuntimeCredentialNotice
                        stale={session()?.runtimeCredentialStale ?? false}
                      />
                      <AgentComposer
                        placeholder={
                          qThread() ? t('qAssistant.messageQ') : undefined
                        }
                        hideModelPicker={qThread()}
                        registerDropFiles={(drop) => {
                          dropFiles = drop;
                        }}
                        autofocus={
                          canAutofocusSplitContent &&
                          !navigatedFromJK() &&
                          !searchTarget()
                        }
                      />
                    </Show>
                  </div>
                </AgentPanelClearance>
              </AgentComposerRegion>
            </ChangesSplit>
          </SidePanel.Layout>
        </div>
      </StaticMarkdownContext>
    </Show>
  );
}

export default function BlockAgent() {
  const blockId = useBlockId();
  const split = useContext(SplitPanelContext);
  const notificationSource = useGlobalNotificationSource();

  // A block opened from the create menu mounts against a placeholder while
  // `POST /agent-sessions` provisions its sandbox — minutes, during which the
  // user is already typing. When the real id lands the split adopts it in
  // place: the URL becomes the session's, this mount keeps running, and the
  // placeholder is gone from history rather than being a back step to
  // nowhere.
  const adoptSessionId = (sessionId: string) => {
    split?.handle.adoptContentId({ type: 'agent', nextId: sessionId });
  };

  return (
    <Show when={blockId}>
      {(id) => (
        <>
          <FloatRegion region="dock" priority={10} />
          <AgentSessionProvider blockId={id()} onSessionId={adoptSessionId}>
            <AgentChangesProvider>
              <AgentBlockContent
                active={split?.isPanelActive() ?? false}
                notificationSource={notificationSource}
              />
            </AgentChangesProvider>
          </AgentSessionProvider>
        </>
      )}
    </Show>
  );
}
