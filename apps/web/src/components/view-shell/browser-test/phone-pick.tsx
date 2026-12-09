import '@app/index.css';
import { pressHandlers } from '@ui/utils/press';
import { createMemo, createSignal, For } from 'solid-js';
import { render } from 'solid-js/web';
import { useViewShell, ViewShell } from '../ViewShell';
import { ViewSidebar } from '../ViewSidebar';

const chats = ['Setup test', 'Fix the login test', 'Ship the minimap'];
const folders = ['Inbox', 'Drafts', 'Sent'];

const CHANNELS = Array.from({ length: 60 }, (_, index) =>
  index === 0 ? 'general' : `channel-${index}`
);
const ROW_PX = 32;

/** A virtualized rail like Channels: only rows in view are mounted. */
function ChannelRail(props: {
  current: string;
  onPick: (name: string) => void;
}) {
  const [top, setTop] = createSignal(0);
  const first = () => Math.floor(top() / ROW_PX);
  const shown = createMemo(() => CHANNELS.slice(first(), first() + 8));
  return (
    <div
      role="tree"
      aria-label="Channels"
      data-testid="channel-rail"
      class="relative h-48 overflow-y-auto"
      onScroll={(event) => setTop(event.currentTarget.scrollTop)}
    >
      <div style={{ height: `${CHANNELS.length * ROW_PX}px` }}>
        <div style={{ transform: `translateY(${first() * ROW_PX}px)` }}>
          <For each={shown()}>
            {(name) => (
              <div
                role="treeitem"
                aria-selected={props.current === name}
                aria-current={props.current === name ? 'page' : undefined}
                class="flex h-8 items-center px-3 text-sm aria-[current=page]:bg-active"
                onClick={() => props.onPick(name)}
              >
                # {name}
              </div>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}

/** Touch panes open navigation from their own chrome; this stands in. */
function OpenList() {
  const shell = useViewShell();
  return (
    <button
      type="button"
      class="m-4 rounded-lg border border-edge px-3 py-1"
      onClick={() => shell.aside.expand()}
    >
      Open list
    </button>
  );
}

/** Agents-style rows select on press; plain rows select on click, later. */
function Fixture() {
  const [current, setCurrent] = createSignal('Inbox');
  return (
    <div class="h-screen bg-page text-ink">
      <ViewShell.Root asidePreferenceKey="agents">
        <ViewShell.Aside>
          <ViewSidebar.Content>
            <button type="button" class="px-3 py-1 text-left text-sm">
              Filter
            </button>
            <For each={chats}>
              {(title) => (
                <ViewSidebar.Item
                  as="div"
                  active={current() === title}
                  class="relative"
                  data-row={title}
                >
                  <button
                    type="button"
                    class="absolute inset-0 rounded-lg"
                    aria-label={title}
                    aria-current={current() === title ? 'page' : undefined}
                    {...pressHandlers(() => setCurrent(title))}
                  />
                  <span class="truncate">{title}</span>
                </ViewSidebar.Item>
              )}
            </For>
            <ChannelRail current={current()} onPick={setCurrent} />
            <For each={folders}>
              {(name) => (
                <ViewSidebar.Item
                  active={current() === name}
                  onClick={() => setTimeout(() => setCurrent(name), 120)}
                >
                  {name}
                </ViewSidebar.Item>
              )}
            </For>
          </ViewSidebar.Content>
        </ViewShell.Aside>
        <ViewShell.Main>
          <ViewShell.TopBar class="touch:flex" />
          <OpenList />
          <h1 data-testid="opened" class="p-4 text-lg">
            {current()}
          </h1>
        </ViewShell.Main>
      </ViewShell.Root>
    </div>
  );
}

render(() => <Fixture />, document.getElementById('root')!);
