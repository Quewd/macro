import '@app/index.css';
import { pressHandlers } from '@ui/utils/press';
import { createSignal, For } from 'solid-js';
import { render } from 'solid-js/web';
import { useViewShell, ViewShell } from '../ViewShell';
import { ViewSidebar } from '../ViewSidebar';

const chats = ['Setup test', 'Fix the login test', 'Ship the minimap'];
const folders = ['Inbox', 'Drafts', 'Sent'];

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
