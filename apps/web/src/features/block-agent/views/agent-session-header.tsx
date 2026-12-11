import { ChangesToggle } from '@app/features/changes/changes';
import { t } from '@app/lib/i18n';
import type { BlockTool } from '@components/app/block-tool';
import { BlockToolbar } from '@components/app/block-toolbar';
import { HeaderActionGroup } from '@components/app/HeaderActionGroup';
import { RightPanelToggle, rightPanel } from '@components/app/right-panel';
import { SidePanel } from '@components/app/side-panel';
import {
  SplitHeaderLeft,
  SplitHeaderRight,
} from '@components/app/split-layout/components/SplitHeader';
import { StaticSplitLabel } from '@components/app/split-layout/components/SplitLabel';
import { ToolButton } from '@components/app/tool-button';
import { ProviderIcon } from '@core/component/AI/component/ProviderIcon';
import { BlockLiveIndicators } from '@core/component/LiveIndicators';
import ShareIcon from '@icon/share.svg';
import type { AgentSessionResponse } from '@service-agent-harness/generated/schemas';
import { Button } from '@ui';
import { type Component, type JSX, Show } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { AgentPullRequestChip } from '../component/AgentPullRequestChip';
import { AgentTaskChip } from '../component/AgentTaskChip';
import type { AgentSessionHeaderState } from '../component/agent-session-header';
import { useAgentSession } from '../context/AgentSessionContext';

/** A tool's label, fixed or computed. */
function toolLabel(tool: BlockTool): string {
  return typeof tool.label === 'function' ? tool.label() : tool.label;
}

/**
 * The agent session block's header on desktop: the session's identity, its
 * live viewers, task and pull request, Changes, its external link and Share.
 */
export function AgentSessionHeader(props: {
  session: AgentSessionResponse | undefined;
  header: AgentSessionHeaderState;
  /** Drawn in place of the title text, as quewd's wordmark on its own thread. */
  titleMark?: JSX.Element;
  /** Replaces the model icon; `false` shows none, as q.'s own thread. */
  titleIcon?: JSX.Element;
  /** q.'s own actions: Settings beside Share, the rest in the ⋯ menu. */
  qActions?: { settings: BlockTool; menu: BlockTool[] };
}) {
  const { sessionId, metadata } = useAgentSession();
  const { actions } = props.header;

  return (
    <>
      <SplitHeaderLeft>
        <StaticSplitLabel
          weight="normal"
          icon={
            props.titleIcon === false
              ? undefined
              : (props.titleIcon ?? (
                  <ProviderIcon
                    model={metadata()?.model ?? props.session?.model}
                    class="size-4 shrink-0"
                  />
                ))
          }
          label={props.header.title()}
          mark={props.titleMark}
        />
      </SplitHeaderLeft>

      {/* Session context stays next to the grouped header actions. */}
      <SplitHeaderRight>
        <Show when={props.session && sessionId()}>
          {(id) => <BlockLiveIndicators entityId={id} />}
        </Show>
        <div class="order-[900] flex items-center gap-2">
          <Show when={props.session?.taskId}>
            {(taskId) => <AgentTaskChip taskId={taskId()} />}
          </Show>
          <Show when={props.session?.pullRequestUrl}>
            {(url) => <AgentPullRequestChip url={url()} />}
          </Show>
          <ChangesToggle />
          <HeaderActionGroup label="Session actions">
            <Show when={actions.openExternally.condition?.()}>
              <ToolButton tool={actions.openExternally} grouped />
            </Show>
          </HeaderActionGroup>
        </div>
      </SplitHeaderRight>

      <BlockToolbar
        menuAtEnd
        trailing={
          <>
            <Show when={props.qActions?.settings}>
              {(settings) => (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  class="rounded-full"
                  data-q-settings=""
                  aria-label={toolLabel(settings())}
                  tooltip={toolLabel(settings())}
                  onClick={() => settings().action()}
                >
                  <Dynamic
                    component={settings().icon as Component<{ class?: string }>}
                    class="size-[18px]"
                  />
                </Button>
              )}
            </Show>
            <Show when={props.header.entity()}>
              <Button
                variant="ghost"
                size="icon-sm"
                class="rounded-full"
                aria-label={t('nav.share')}
                tooltip={t('nav.share')}
                onClick={props.header.openShare}
              >
                <ShareIcon class="size-[18px]" />
              </Button>
            </Show>
            <SidePanel.Toggle summary />
            <Show when={!rightPanel.isOpen()}>
              <RightPanelToggle />
            </Show>
          </>
        }
        menuTools={[
          ...(props.qActions?.menu ?? []),
          actions.openExternally,
          actions.share,
        ]}
        ops={props.header.ops()}
        id={sessionId() ?? ''}
        itemType="agent_session"
        entity={props.header.entity()}
        permissions={props.header.permissions()}
        name={props.header.title()}
      />
    </>
  );
}
