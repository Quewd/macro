/**
 * The agent block's side-panel sections, in the repo's
 * `component/sidepanel/<X>SidePanelSections.tsx` convention (the PR block's
 * `PrSidePanelSections` is the template): a fragment of
 * `<SidePanel.Section>` elements that self-register into the enclosing
 * `<SidePanel.Layout>`.
 *
 * The summary reads the live fold; changed files and totals use the shared PR
 * changes controller.
 */

import { DiffCounts } from '@app/components/diff-view';
import { useOptionalChanges } from '@app/features/changes/context/changes-controller';
import { SidePanel } from '@components/app/side-panel';
import { createMemo, For, Show } from 'solid-js';
import { useAgentSession } from '../../context/AgentSessionContext';
import { latestPlan } from '../../state/session-summary';
import { TodoList } from '../../ui';
import { SummarySections } from './SummarySections';

export function AgentSidePanelSections() {
  const { messages } = useAgentSession();
  const plan = createMemo(() => latestPlan(messages()));
  const changes = useOptionalChanges();
  const files = () => changes?.model.files() ?? [];
  const totals = () => changes?.changeCounts();

  return (
    <>
      <SummarySections messages={messages()} />

      <Show when={plan()}>
        {(entries) => (
          <SidePanel.Section id="plan" title="Plan" defaultOpen order={5}>
            <TodoList
              todos={entries().map((entry) => ({
                content: entry.content,
                status: entry.status,
              }))}
            />
          </SidePanel.Section>
        )}
      </Show>

      <Show when={files().length > 0}>
        <SidePanel.Section
          id="files"
          title={
            <SidePanel.CountTitle
              label="Changed files"
              count={files().length}
            />
          }
          defaultOpen
          order={20}
          actions={
            <Show when={totals()}>
              {(counts) => <DiffCounts {...counts()} />}
            </Show>
          }
        >
          <div class="flex flex-col gap-1">
            <For each={files()}>
              {(file) => (
                <div class="flex items-center gap-2 text-xs">
                  <span
                    class="min-w-0 flex-1 truncate text-ink"
                    title={file.path}
                  >
                    {file.path}
                  </span>
                  <DiffCounts
                    additions={file.additions}
                    deletions={file.deletions}
                  />
                </div>
              )}
            </For>
          </div>
        </SidePanel.Section>
      </Show>
    </>
  );
}
