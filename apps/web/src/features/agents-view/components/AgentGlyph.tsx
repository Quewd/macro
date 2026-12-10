import { CURSOR_BOT_ID } from '@core/constant/cursorAgent';
import { MACRO_AGENT_BOT_ID } from '@core/constant/quewdAgent';
import { MACRO_CODER_BOT_ID } from '@core/constant/quewdCoder';
import ClaudeLogo from '@icon/claude-color.svg';
import MacroLogo from '@icon/quewd-logo.svg';
import CodeIcon from '@icon/system/regular/code.svg';
import RobotIcon from '@icon/system/regular/robot.svg';
import CodexLogo from '@icon/wide-codex-ide.svg';
import CursorIcon from '@icon/wide-cursor-ide.svg';
import HermesLogo from '@icon/wide-hermes.svg';
import { cn } from '@ui';
import { type JSX, Show } from 'solid-js';
import { match } from 'ts-pattern';
import { localAgentKind } from '../core/local-agent-kinds';
import { MACRO_PERSONA_ID } from '../core/roster';

/** What an agent's avatar shows when it has no picture of its own. */
export type GlyphAgent = {
  id: string;
  botId?: string;
  name: string;
  avatarUrl?: string;
};

const MACRO_IDS: ReadonlySet<string> = new Set([
  MACRO_PERSONA_ID,
  MACRO_AGENT_BOT_ID,
  MACRO_CODER_BOT_ID,
]);

/** A local agent without a shipped logo (OpenCode, OpenClaw) wears its initial. */
function Monogram(props: { letter: string; class?: string }) {
  return (
    <span
      aria-hidden="true"
      class={cn(
        'flex items-center justify-center text-xs font-semibold',
        props.class ?? 'ph'
      )}
    >
      {props.letter}
    </span>
  );
}

/**
 * The mark for an agent: Quewd's own logo, Cursor's, a local agent's logo
 * (Claude Code, Codex), its initial, or a robot.
 */
export function AgentIcon(props: {
  agent: Pick<GlyphAgent, 'id' | 'botId'> & { name?: string; harness?: string };
  class?: string;
}) {
  const id = () => props.agent.botId ?? props.agent.id;
  const cls = () => props.class ?? 'ph';
  const local = () =>
    localAgentKind({
      id: props.agent.id,
      botId: props.agent.botId,
      name: props.agent.name,
      harness: props.agent.harness,
    });
  return (
    <Show
      when={MACRO_IDS.has(id())}
      fallback={
        <Show
          when={id() === CURSOR_BOT_ID}
          fallback={
            <Show when={local()} fallback={<RobotIcon class={cls()} />} keyed>
              {(slug) =>
                match(slug)
                  .with('claude-code', () => <ClaudeLogo class={cls()} />)
                  .with('codex', () => <CodexLogo class={cls()} />)
                  .with('hermes', () => <HermesLogo class={cls()} />)
                  .with('opencode', () => <Monogram letter="O" class={cls()} />)
                  .with('openclaw', () => <Monogram letter="C" class={cls()} />)
                  .exhaustive()
              }
            </Show>
          }
        >
          <CursorIcon class={cls()} />
        </Show>
      }
    >
      <MacroLogo class={cls()} />
    </Show>
  );
}

/** The `</>` mark a coder wears on its avatar. */
export function CodeMark(props: { hidden?: boolean }) {
  return (
    <span class="codemark" aria-hidden="true" hidden={props.hidden}>
      <CodeIcon class="ph" />
    </span>
  );
}

/**
 * Avatar with the coder mark. `cls` names the avatar shape the design uses
 * where it sits: `av` in cards and rows, `bigav` in the editor.
 */
export function AgentAvatar(props: {
  agent: GlyphAgent;
  coder: boolean;
  cls?: 'av' | 'bigav';
  /** Size override for compact identity surfaces; material stays agent-owned. */
  class?: string;
  iconClass?: string;
  children?: JSX.Element;
}) {
  return (
    <span class="avw relative inline-grid shrink-0">
      <span
        data-agent-avatar
        class={cn(
          props.cls ?? 'av',
          'flex shrink-0 items-center justify-center overflow-hidden rounded-full',
          props.cls !== 'bigav' && 'bg-surface-1 text-ink-muted',
          props.class
        )}
      >
        <Show
          when={props.agent.avatarUrl}
          fallback={<AgentIcon agent={props.agent} class={props.iconClass} />}
        >
          {(url) => (
            <img
              src={url()}
              alt=""
              style={{
                width: '100%',
                height: '100%',
                'object-fit': 'cover',
                'border-radius': 'inherit',
              }}
            />
          )}
        </Show>
      </span>
      <Show when={props.coder}>
        <CodeMark />
      </Show>
      {props.children}
    </span>
  );
}
