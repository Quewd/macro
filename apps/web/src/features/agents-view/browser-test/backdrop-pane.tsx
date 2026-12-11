// A split's body as SplitPanel draws it (`relative isolate`, the page on top)
// with the cell field behind a page that has no surface of its own, beside a
// navigation that keeps its own surface (phones show the page alone). `?page=drive|channels|chat|explore`
// stands in for Assets, Messages, a chat and Explore (which draws no field).
import '@app/index.css';
import { splitShowsBackdrop } from '@components/app/split-layout/components/split-backdrop';
import { For, Show } from 'solid-js';
import { render } from 'solid-js/web';
import { QuewdBackdrop } from '../components/quewd-backdrop/QuewdBackdrop';

type Look = { nav: string; title: string; rows: string[]; type: string };

const LOOKS: Record<string, Look> = {
  drive: {
    nav: 'Assets',
    title: 'Assets',
    rows: ['Brand Films', 'Clients', 'John Bucog', 'References'],
    type: 'component',
  },
  channels: {
    nav: 'Messages',
    title: '# general',
    rows: [
      'The cut is up for review',
      'Rendered v2, 0:42',
      'Looks great, ship it',
    ],
    type: 'component',
  },
  chat: {
    nav: 'Chats',
    title: 'A 30s UGC ad for my brand',
    rows: ['A 30s UGC ad for my brand', 'Here is a first script and shot list'],
    type: 'chat',
  },
  explore: { nav: 'Explore', title: 'Explore', rows: [], type: 'component' },
};

const PAGE = new URLSearchParams(window.location.search).get('page') ?? 'drive';
const LOOK = LOOKS[PAGE] ?? LOOKS.drive!;

render(
  () => (
    <div class="flex h-screen w-full bg-page text-ink">
      <div class="hidden h-full w-14 shrink-0 bg-page sm:block" />
      <div class="h-full min-w-0 flex-1 bg-panel">
        <div class="@container/split relative isolate flex size-full min-h-0 overflow-hidden">
          <Show when={splitShowsBackdrop({ type: LOOK.type, id: PAGE }, false)}>
            <QuewdBackdrop cover="parent" />
          </Show>
          <aside
            data-view-shell-aside
            class="hidden h-full w-[280px] shrink-0 bg-page p-4 text-sm sm:block"
          >
            {LOOK.nav}
          </aside>
          <main class="flex min-w-0 flex-1 flex-col gap-3 p-6 text-sm">
            <div class="font-semibold">{LOOK.title}</div>
            <For each={LOOK.rows}>
              {(row) => <div class="text-ink-muted">{row}</div>}
            </For>
          </main>
        </div>
      </div>
    </div>
  ),
  document.getElementById('root')!
);
