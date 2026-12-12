import { Topbar } from '@app/features/agents-view/components/Topbar';
import { relativeAge } from '@app/features/agents-view/core/format-age';
import { WorkingDots } from '@app/features/block-agent/ui/WorkingDots';
import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import {
  createEffect,
  createSignal,
  For,
  type JSX,
  Match,
  on,
  Show,
  Switch,
} from 'solid-js';
import {
  resultFor,
  resumeCommand,
  startedInLabel,
  type TerminalItem,
  type TerminalSession,
} from '../core/bridge';
import { createTerminalMirror } from '../core/live';

const FILES_SHOWN = 30;

/**
 * A read-only, live mirror of a Claude Code or Codex session running outside
 * the app: what was said, what it ran, which files it read.
 */
export function TerminalSessionPane(props: {
  session: TerminalSession;
  onBack?: () => void;
  /** The "Continue here" control, given the session as last read. */
  continueAction?: (session: TerminalSession) => JSX.Element;
}) {
  const live = createTerminalMirror(() => props.session);
  const session = () => live.session();
  let scroller: HTMLDivElement | undefined;
  let pinned = true;
  createEffect(
    on(
      () => live.mirror().items.length,
      () => {
        if (pinned && scroller)
          queueMicrotask(() => {
            if (scroller) scroller.scrollTop = scroller.scrollHeight;
          });
      }
    )
  );

  return (
    <div
      class="flex h-full min-h-0 flex-col"
      data-terminal-mirror={session().id}
    >
      <Topbar title={session().title} onBack={props.onBack}>
        <Show when={resumeCommand(session())}>
          {(command) => <CopyResumeButton command={command()} />}
        </Show>
        {props.continueAction?.(session())}
      </Topbar>
      <div class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-edge-muted px-4 py-2 text-xs text-ink-muted">
        <span
          class="flex items-center gap-1.5 font-medium"
          classList={{
            'text-accent': session().working,
            'text-ink-muted': !session().working,
          }}
        >
          <Show
            when={session().working}
            fallback={
              <span class="size-2 rounded-full border-[1.5px] border-ink/30" />
            }
          >
            <WorkingDots />
          </Show>
          {session().working
            ? t('agentWork.mirrorWorking')
            : t('agentWork.mirrorIdle')}
        </span>
        <span>{startedInLabel(session())}</span>
        <span class="truncate font-mono">{session().cwd}</span>
        <span>{relativeAge(session().lastActivityMs)}</span>
        <span class="ml-auto text-ink-extra-muted">
          {t('agentWork.mirrorReadOnly')}
        </span>
      </div>
      <Show when={live.mirror().files.length > 0}>
        <details class="shrink-0 border-b border-edge-muted px-4 py-2 text-xs">
          <summary class="text-ink-muted">
            {t('agentWork.mirrorFiles', { count: live.mirror().files.length })}
          </summary>
          <ul class="mt-1.5 flex flex-wrap gap-1">
            <For each={live.mirror().files.slice(-FILES_SHOWN).reverse()}>
              {(file) => (
                <li class="max-w-full truncate rounded-md bg-hover px-1.5 py-0.5 font-mono text-[11px] text-ink">
                  {file.split('/').slice(-2).join('/')}
                </li>
              )}
            </For>
          </ul>
        </details>
      </Show>
      <div
        ref={scroller}
        class="min-h-0 flex-1 overflow-y-auto px-4 py-4"
        onScroll={(event) => {
          const el = event.currentTarget;
          pinned = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        <div class="mx-auto flex max-w-3xl flex-col gap-3">
          <Show
            when={live.loaded()}
            fallback={
              <p class="text-sm text-ink-muted">
                {session().computer
                  ? t('agentWork.mirrorOnOtherComputer', {
                      computer: session().computer ?? '',
                    })
                  : t('agentWork.mirrorReading')}
              </p>
            }
          >
            <For each={live.mirror().items}>
              {(item) => <MirrorItem item={item} items={live.mirror().items} />}
            </For>
          </Show>
        </div>
      </div>
    </div>
  );
}

/** Copies the Terminal command that reopens the session where it ran. */
function CopyResumeButton(props: { command: string }) {
  const [copied, setCopied] = createSignal(false);
  const copy = async () => {
    await navigator.clipboard.writeText(props.command);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button
      type="button"
      class="shrink-0 rounded-md px-2 py-1 text-xs text-ink-muted hover:bg-hover hover:text-ink"
      title={props.command}
      data-terminal-resume
      onClick={() => fireAndForget(copy(), 'terminal-sessions.resume')}
    >
      {copied() ? t('agentWork.resumeCopied') : t('agentWork.resumeInTerminal')}
    </button>
  );
}

function MirrorItem(props: { item: TerminalItem; items: TerminalItem[] }) {
  return (
    <Switch>
      <Match when={props.item.kind === 'user' && props.item}>
        {(item) => (
          <div class="self-end max-w-[85%] whitespace-pre-wrap break-words rounded-2xl bg-hover px-3.5 py-2 text-sm text-ink">
            {item().text}
          </div>
        )}
      </Match>
      <Match when={props.item.kind === 'assistant' && props.item}>
        {(item) => (
          <div class="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">
            {item().text}
          </div>
        )}
      </Match>
      <Match when={props.item.kind === 'toolCall' && props.item}>
        {(item) => {
          const result = () => resultFor(props.items, item().id);
          return (
            <details class="rounded-lg border border-edge-muted text-xs">
              <summary
                class="truncate px-2.5 py-1.5 font-mono text-ink-muted"
                classList={{ 'text-failure': result()?.isError }}
              >
                {item().summary}
              </summary>
              <Show when={result()}>
                {(r) => (
                  <pre class="max-h-64 overflow-auto whitespace-pre-wrap break-words border-t border-edge-muted px-2.5 py-1.5 font-mono text-[11px] text-ink-muted">
                    {r().text || t('agentWork.mirrorNoOutput')}
                  </pre>
                )}
              </Show>
            </details>
          );
        }}
      </Match>
    </Switch>
  );
}
