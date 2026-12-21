import '@app/index.css';
import { UserContextProvider } from '@core/context/user';
import { authKeys } from '@queries/auth/keys';
import type { UserInfoData } from '@queries/auth/user-info';
import { queryClient } from '@queries/client';
import { QueryClientProvider } from '@tanstack/solid-query';
import { For, type JSX } from 'solid-js';
import { render } from 'solid-js/web';
import { QHero } from '../components/QHero';
import {
  reportComposerListening,
  reportIQSpeaking,
  setPickerOpen,
} from '../iq/composer-activity';
import { IQCharacter } from '../iq/IQCharacter';
import { IQTop } from '../iq/IQTop';
import { IQ_KINDS, IQ_STATES } from '../iq/quewd-iq';
import { setTurn, useAgentSession } from './session';

/**
 * `?page=sheet`: every drawing in every state, and at avatar sizes.
 * `?page=thread` (default): the top of iQ's own thread as Block mounts it,
 * driven from the test through `window.iqFixture`.
 */
const page = new URLSearchParams(location.search).get('page') ?? 'thread';

function Sheet() {
  return (
    <main class="min-h-screen bg-page p-6 text-ink">
      <div class="grid grid-cols-[120px_repeat(4,150px)_56px_32px] items-center gap-3">
        <span />
        <For each={IQ_STATES}>
          {(state) => <b class="text-center text-sm">{state}</b>}
        </For>
        <b class="text-center text-xs">56</b>
        <b class="text-center text-xs">32</b>
        <For each={IQ_KINDS}>
          {(kind) => (
            <>
              <code class="text-xs text-ink-muted">{kind}</code>
              <For each={IQ_STATES}>
                {(state) => (
                  <div class="rounded-2xl bg-panel p-1">
                    <IQCharacter kind={kind} state={state} class="size-36" />
                  </div>
                )}
              </For>
              <IQCharacter kind={kind} class="size-14" />
              <IQCharacter kind={kind} class="size-8" />
            </>
          )}
        </For>
      </div>
    </main>
  );
}

function Bubble(props: { mine?: boolean; children: JSX.Element }) {
  return (
    <p
      class={
        props.mine
          ? 'ml-auto max-w-[75%] rounded-2xl bg-panel px-4 py-2'
          : 'max-w-[85%] py-2'
      }
    >
      {props.children}
    </p>
  );
}

function Thread() {
  const { sessionId } = useAgentSession();
  Object.assign(window, {
    iqFixture: {
      listen: (on: boolean) => reportComposerListening(sessionId(), on),
      write: (on: boolean) => setTurn(on ? 'running' : 'idle'),
      speak: (on: boolean) => reportIQSpeaking(on),
      customize: () => setPickerOpen(true),
    },
  });
  return (
    <main class="relative flex h-screen flex-col overflow-hidden bg-page text-ink">
      <QHero mark={<IQTop />} />
      <div class="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-2 overflow-y-auto px-4 pt-28">
        <Bubble mine>What is on my plate today?</Bubble>
        <Bubble>
          Three things: the review for the launch cut, two client replies, and
          the invoice you flagged yesterday.
        </Bubble>
      </div>
      <div class="mx-auto mb-4 w-full max-w-2xl px-4">
        <div class="rounded-3xl bg-panel px-4 py-4 text-ink-muted">
          Message iQ
        </div>
      </div>
    </main>
  );
}

const me = {
  authenticated: true,
  id: 'macro|iq-fixture@example.com',
  email: 'iq-fixture@example.com',
  permissions: [],
} satisfies Partial<UserInfoData>;
queryClient.setQueryData(authKeys.userInfo.queryKey, me);

const root = document.getElementById('root');
if (!root) throw new Error('Fixture root missing');
render(
  () => (
    <QueryClientProvider client={queryClient}>
      <UserContextProvider>
        {page === 'sheet' ? <Sheet /> : <Thread />}
      </UserContextProvider>
    </QueryClientProvider>
  ),
  root
);
