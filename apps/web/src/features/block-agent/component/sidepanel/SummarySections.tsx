/**
 * What a session made and used, as the header's Summary shows it: outputs,
 * subagents, background processes and sources, read off the transcript.
 */

import { SidePanel } from '@components/app/side-panel';
import { openExternalUrl } from '@core/util/url';
import GlobeIcon from '@icon/system/regular/globe.svg';
import TerminalIcon from '@icon/system/regular/terminal.svg';
import type { FoldedMessage } from '@service-agent-fold/generated/types';
import { type Component, createMemo, For, Show } from 'solid-js';
import { summarize } from '../../state/session-outputs';

type Row = { label: string; href?: string };

function Rows(props: { rows: Row[]; icon: Component<{ class?: string }> }) {
  return (
    <Show
      when={props.rows.length > 0}
      fallback={<div class="text-xs text-ink-extra-muted">None yet</div>}
    >
      <div class="flex flex-col">
        <For each={props.rows}>
          {(row) => (
            <button
              type="button"
              title={row.label}
              disabled={!row.href}
              class="flex min-w-0 items-center gap-2 rounded-md py-1 text-left text-sm text-ink not-disabled:hover:bg-hover"
              onClick={() => row.href && openExternalUrl(row.href)}
            >
              <props.icon class="size-4 shrink-0 text-ink-muted" />
              <span class="min-w-0 truncate">{row.label}</span>
            </button>
          )}
        </For>
      </div>
    </Show>
  );
}

const linkRow = (url: string): Row => ({
  label: url.replace(/^https?:\/\//, ''),
  href: url,
});

export function SummarySections(props: { messages: FoldedMessage[] }) {
  const summary = createMemo(() => summarize(props.messages));
  const done = () =>
    summary().subagents.filter((agent) => agent.status !== 'running').length;

  return (
    <>
      <SidePanel.Section id="outputs" title="Outputs" defaultOpen order={1}>
        <Rows rows={summary().outputs.map(linkRow)} icon={GlobeIcon} />
      </SidePanel.Section>
      <SidePanel.Section id="subagents" title="Subagents" defaultOpen order={2}>
        <Show
          when={summary().subagents.length > 0}
          fallback={<div class="text-xs text-ink-extra-muted">None yet</div>}
        >
          <div class="text-sm text-ink-muted">
            {done()} of {summary().subagents.length} done
          </div>
        </Show>
      </SidePanel.Section>
      <SidePanel.Section
        id="background"
        title="Background processes"
        defaultOpen
        order={3}
      >
        <Rows
          rows={summary().background.map((label) => ({ label }))}
          icon={TerminalIcon}
        />
      </SidePanel.Section>
      <SidePanel.Section id="sources" title="Sources" defaultOpen order={4}>
        <Rows rows={summary().sources.map(linkRow)} icon={GlobeIcon} />
      </SidePanel.Section>
    </>
  );
}
