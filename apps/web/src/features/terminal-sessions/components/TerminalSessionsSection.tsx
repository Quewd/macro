import { CollapsibleSection, ViewSidebar } from '@app/components/view-shell';
import { ConversationRowRoot } from '@app/features/agents-view/components/conversation-row/root';
import { ConversationRowStatus } from '@app/features/agents-view/components/conversation-row/status';
import { ConversationRowTitle } from '@app/features/agents-view/components/conversation-row/title';
import { ConversationRowTrailing } from '@app/features/agents-view/components/conversation-row/trailing';
import { compactAge } from '@app/features/agents-view/core/format-age';
import { formatLocale, t } from '@app/lib/i18n';
import { cn } from '@ui';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { type TerminalSession, visibleSessions } from '../core/bridge';
import { createTerminalSessionList } from '../core/live';

const SHOWN = 12;

export function terminalSessionKey(session: TerminalSession): string {
  return `${session.source}:${session.id}`;
}

/**
 * "On this Mac": Claude Code and Codex sessions started outside the app.
 * Renders nothing unless the local session bridge answers.
 */
export function TerminalSessionsSection(props: {
  activeKey?: string;
  search?: string;
  onOpen: (session: TerminalSession) => void;
}) {
  const list = createTerminalSessionList();
  const [open, setOpen] = createSignal(true);
  const [all, setAll] = createSignal(false);
  const matching = createMemo(() => {
    const query = props.search?.trim().toLowerCase();
    return query
      ? list
          .sessions()
          .filter((s) =>
            `${s.title} ${s.project}`.toLowerCase().includes(query)
          )
      : list.sessions();
  });
  const rows = createMemo(() =>
    visibleSessions(matching(), all() ? Number.POSITIVE_INFINITY : SHOWN)
  );
  const hidden = () => matching().length - rows().length;
  return (
    <Show when={list.available() && list.sessions().length > 0}>
      <CollapsibleSection.Root
        open={open()}
        onOpenChange={setOpen}
        class={cn(
          'flex min-h-0 flex-col',
          open() ? 'max-h-(--pinned-section-cap)' : 'shrink-0'
        )}
        data-terminal-sessions
      >
        <CollapsibleSection.Header>
          <CollapsibleSection.Trigger>
            <span>
              {list.from() === 'mac'
                ? t('agentWork.onThisMac')
                : t('agentWork.onYourMac')}
            </span>
            <span class="text-ink-extra-muted tabular-nums">
              {list.sessions().filter((s) => s.working).length || ''}
            </span>
            <CollapsibleSection.Indicator />
          </CollapsibleSection.Trigger>
        </CollapsibleSection.Header>
        <CollapsibleSection.Content class="flex min-h-0 flex-col">
          <ViewSidebar.Nav
            class="min-h-0 shrink overflow-auto"
            aria-label={t('agentWork.sessionsOnThisMac')}
          >
            <For each={rows()}>
              {(session) => (
                <ConversationRowRoot
                  id={terminalSessionKey(session)}
                  title={session.title}
                  kind="code"
                  state={session.working ? 'working' : 'dormant'}
                  active={props.activeKey === terminalSessionKey(session)}
                  onOpen={() => props.onOpen(session)}
                >
                  <ConversationRowStatus />
                  <ConversationRowTitle />
                  <span class="pointer-events-none relative max-w-[35%] shrink-0 truncate text-xs text-ink-extra-muted">
                    {session.project}
                  </span>
                  <ConversationRowTrailing
                    age={compactAge(
                      session.lastActivityMs,
                      Date.now(),
                      formatLocale()
                    )}
                  />
                </ConversationRowRoot>
              )}
            </For>
            <Show when={hidden() > 0 || all()}>
              <button
                type="button"
                class="w-full px-3 py-1.5 text-left text-xs text-ink-muted hover:text-ink"
                data-terminal-sessions-more
                onClick={() => setAll(!all())}
              >
                {all()
                  ? t('agentWork.showFewerSessions')
                  : t('agentWork.showAllSessions', {
                      count: matching().length,
                    })}
              </button>
            </Show>
          </ViewSidebar.Nav>
        </CollapsibleSection.Content>
      </CollapsibleSection.Root>
    </Show>
  );
}
