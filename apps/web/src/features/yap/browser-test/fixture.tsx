import '@fontsource-variable/inter';
import '../../../index.css';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import { createSignal, For } from 'solid-js';
import { render } from 'solid-js/web';
import { DictationButton } from '../../dictation/components/dictation-controls';
import { YapButton } from '../../dictation/components/yap-button';
import type { DictationController } from '../../dictation/core/types';
import { quewdDarkTheme } from '../../theme/themes/quewd-dark';
import { quewdLightTheme } from '../../theme/themes/quewd-light';
import { themeCssVars } from '../../theme/utils/themeCssVars';
import { YapMenu } from '../components/yap-menu';
import { yapMessage, yapThread } from '../surfaces/actions';

const params = new URLSearchParams(window.location.search);
const dark = params.has('dark');
for (const [key, token] of Object.entries(
  themeCssVars(dark ? quewdDarkTheme : quewdLightTheme)
))
  document.documentElement.style.setProperty(key, token);
document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
document.documentElement.dataset.themeLight = String(!dark);
document.documentElement.dataset.touchDevice = String(isTouchDevice());

const ROWS = [
  [
    'm1',
    'Todd Anderson',
    'Hey so I talked to AllSet and we need the 4 revised cuts by Friday, Nov 27 at 3 PM.',
  ],
  ['m2', 'Eric', 'Ok. What is the budget?'],
  [
    'm3',
    'Todd Anderson',
    "The budget is $1,500 and I won't approve anything over that. Also don't add music unless I sign off first.",
  ],
  ['m4', 'Eric', 'Got it, sending cuts Thursday.'],
] as const;

const dictation: DictationController = {
  phase: () => 'idle',
  active: () => false,
  volumeHistory: () => [],
  elapsedMs: () => 0,
  limitReached: () => false,
  message: () => '',
  messageTone: () => 'info',
  clearMessage: () => {},
  label: () => 'Start dictation',
  disabled: () => false,
  start: async () => {},
  confirm: async () => {},
  cancel: () => {},
};

function Page() {
  const [last, setLast] = createSignal('');
  return (
    <div class="mx-auto flex h-screen max-w-[720px] flex-col gap-3 p-4 text-ink">
      <h1 class="text-lg font-medium">AllSet cuts</h1>
      <div
        data-yap-surface
        class="flex-1 space-y-3 overflow-auto rounded-xl border border-edge p-3"
      >
        <For each={ROWS}>
          {([id, author, text]) => (
            <div
              data-yap-row
              data-yap-author={author}
              data-message-id={id}
              id={`row-${id}`}
              class="text-sm"
            >
              <div class="text-xs text-ink-muted">{author}</div>
              <p>{text}</p>
              {id === 'm3' && (
                <div data-yap-skip class="text-xs text-ink-muted">
                  tool: looked up AllSet order #2210
                </div>
              )}
            </div>
          )}
        </For>
      </div>
      <div class="flex gap-2">
        <button
          type="button"
          data-testid="row-yap"
          class="rounded border border-edge px-2 py-1 text-xs"
          onClick={() => {
            yapMessage('m3');
            setLast('message');
          }}
        >
          Message action: Yap
        </button>
        <button
          type="button"
          data-testid="thread-yap"
          class="rounded border border-edge px-2 py-1 text-xs"
          onClick={() => {
            yapThread('m1');
            setLast('thread');
          }}
        >
          Message action: Yap thread
        </button>
        <span class="text-xs text-ink-muted">{last()}</span>
      </div>
      <div class="flex items-center justify-end gap-1 rounded-2xl border border-edge p-2">
        <span class="mr-auto text-sm text-ink-muted">Message iQ…</span>
        <DictationButton dictation={dictation} allowTouch />
        <YapButton startYap={dictation.start} />
      </div>
      <YapMenu />
    </div>
  );
}

render(() => <Page />, document.getElementById('root') as HTMLElement);
