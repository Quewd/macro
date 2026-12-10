import '@app/index.css';
import { AgentSessionRow } from '@app/features/agents-view/components/AgentSessionRow';
import { render } from 'solid-js/web';
import { ViewSidebar } from '../ViewSidebar';

// Every row shape the Messages and Agents side panels draw, side by side:
// plain rows with and without a dot, the current row that is also unread, a
// favorite (dot drawn by ViewSidebar.UnreadDot), a two-line teammate row, and
// agent sessions (unread, failed, two lines, working, read).
function Panel(props: { name: string; children: unknown }) {
  return (
    <aside
      data-panel={props.name}
      class="flex w-[360px] flex-col gap-(--sidebar-row-gap) rounded-xl border border-edge-muted bg-panel p-(--sidebar-gutter)"
    >
      <div class="px-(--sidebar-item-inset) pb-2 text-sm font-medium text-ink">
        {props.name}
      </div>
      {props.children as never}
    </aside>
  );
}

function Fixture() {
  return (
    <div class="flex min-h-screen gap-6 bg-page p-6 text-ink">
      <Panel name="Messages">
        <ViewSidebar.Item as="div" unread data-row="channel-unread">
          <span class="min-w-0 flex-1 truncate">design-reviews</span>
        </ViewSidebar.Item>
        <ViewSidebar.Item as="div" active unread data-row="current-unread">
          <span class="min-w-0 flex-1 truncate">Dana Ortiz</span>
        </ViewSidebar.Item>
        <ViewSidebar.Item as="div" data-row="channel-read">
          <span class="min-w-0 flex-1 truncate">general</span>
        </ViewSidebar.Item>
        <ViewSidebar.Item as="div" data-row="favorite-unread">
          <span class="min-w-0 flex-1 truncate">Launch plan (favorite)</span>
          <ViewSidebar.UnreadDot />
        </ViewSidebar.Item>
      </Panel>
      <Panel name="Agents">
        <ViewSidebar.Item
          as="div"
          unread
          class="h-[58px] items-center gap-3 py-2"
          data-row="teammate-waiting"
        >
          <span class="block size-[42px] shrink-0 rounded-full bg-control-raised" />
          <span class="flex min-w-0 flex-1 flex-col gap-1">
            <span class="truncate text-[15px] leading-5 font-medium">
              Claude
            </span>
            <span class="truncate text-[13.5px] text-ink-muted">Needs you</span>
          </span>
        </ViewSidebar.Item>
        <AgentSessionRow
          id="a"
          title="A pricing page for a video"
          kind="chat"
          state="dormant"
          timestamp="5h"
          unread
          leadingDot="unread"
          hideLeading
          leading={<span />}
        />
        <AgentSessionRow
          id="b"
          title="Fix the login bug"
          kind="code"
          state="dormant"
          timestamp="5h"
          unread
          leadingDot="unread"
          hideLeading
          leading={<span />}
        >
          <span class="block truncate text-xs">quewd/app · main</span>
        </AgentSessionRow>
        <AgentSessionRow
          id="c"
          title="Setup test"
          kind="chat"
          state="dormant"
          timestamp="4h"
          failed
          leadingDot="failed"
          hideLeading
          leading={<span />}
        />
        <AgentSessionRow
          id="d"
          title="Just wanted to test this"
          kind="chat"
          state="dormant"
          timestamp="4h"
          hideLeading
          leading={<span />}
        />
      </Panel>
    </div>
  );
}

render(() => <Fixture />, document.getElementById('root')!);
