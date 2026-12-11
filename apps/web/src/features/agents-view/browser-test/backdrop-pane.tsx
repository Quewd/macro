// A split's body as SplitPanel draws it (`relative isolate`, the page on top)
// with the cell field behind a page that has no surface of its own, beside a
// navigation that keeps its own surface. `?page=explore` draws no field.
import '@app/index.css';
import { splitShowsBackdrop } from '@components/app/split-layout/components/split-backdrop';
import { Show } from 'solid-js';
import { render } from 'solid-js/web';
import { QuewdBackdrop } from '../components/quewd-backdrop/QuewdBackdrop';

const page = new URLSearchParams(window.location.search).get('page') ?? 'drive';

render(
  () => (
    <div class="flex h-screen w-full bg-page text-ink">
      <div class="h-full w-14 shrink-0 bg-page" />
      <div class="h-full min-w-0 flex-1 bg-panel">
        <div class="@container/split relative isolate flex size-full min-h-0 overflow-hidden">
          <Show
            when={splitShowsBackdrop({ type: 'component', id: page }, false)}
          >
            <QuewdBackdrop cover="parent" />
          </Show>
          <aside
            data-view-shell-aside
            class="h-full w-[280px] shrink-0 bg-page p-4 text-sm"
          >
            Assets
          </aside>
          <main class="flex min-w-0 flex-1 flex-col gap-3 p-6 text-sm">
            <div class="font-semibold">{page}</div>
            <div class="text-ink-muted">
              Rows sit on the field; the navigation keeps its own surface.
            </div>
          </main>
        </div>
      </div>
    </div>
  ),
  document.getElementById('root')!
);
