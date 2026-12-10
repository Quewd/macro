import { lessonsClient } from '@service-cognition/lessons';
import {
  createResource,
  createSignal,
  For,
  type JSX,
  Show,
} from 'solid-js';
import { SettingsButton, SettingsRow, SettingsSection } from './primitives';

const SOURCE_LABEL = {
  tool_failure: 'A tool call failed',
  user_correction: 'You corrected it',
  user_rejection: 'You rejected it',
  agent_note: 'Noted by the agent',
} as const;

/**
 * What every agent on this account has learned from its own mistakes (Quew,
 * and Claude Code or Codex paired over MCP). Lessons that keep proving right
 * are promoted; ones that stop working retire themselves. Delete any that are
 * wrong.
 */
export function AgentLessons(): JSX.Element {
  const [lessons, { refetch }] = createResource(async () => {
    const result = await lessonsClient.list();
    return result.isOk() ? result.value.lessons : [];
  });
  const [showRetired, setShowRetired] = createSignal(false);
  const visible = () =>
    (lessons() ?? []).filter(
      (lesson) => showRetired() || lesson.status === 'active'
    );
  const retiredCount = () =>
    (lessons() ?? []).filter((lesson) => lesson.status === 'retired').length;

  const forget = async (id: string) => {
    await lessonsClient.remove(id);
    await refetch();
  };

  return (
    <SettingsSection
      title="What agents have learned"
      description="Short lessons from mistakes and corrections. Every agent reads them before it starts and adds to them when something goes wrong."
      actions={
        <Show when={retiredCount() > 0}>
          <SettingsButton onClick={() => setShowRetired((shown) => !shown)}>
            {showRetired() ? 'Hide' : 'Show'} retired ({retiredCount()})
          </SettingsButton>
        </Show>
      }
    >
      <Show
        when={visible().length > 0}
        fallback={
          <p class="text-sm text-ink-muted">
            Nothing yet. Lessons appear here after an agent hits a problem.
          </p>
        }
      >
        <For each={visible()}>
          {(lesson) => (
            <SettingsRow
              align="start"
              label={
                <span class={lesson.status === 'retired' ? 'opacity-60' : ''}>
                  {lesson.doInstead}
                </span>
              }
              description={
                <>
                  Tried: {lesson.tried}. Went wrong: {lesson.wentWrong}.{' '}
                  {SOURCE_LABEL[lesson.source]} ({lesson.agent}, {lesson.scope}
                  {lesson.promoted ? ', trusted' : ''}
                  {lesson.status === 'retired' ? ', retired' : ''}).
                </>
              }
            >
              <SettingsButton onClick={() => forget(lesson.id)}>
                Delete
              </SettingsButton>
            </SettingsRow>
          )}
        </For>
      </Show>
    </SettingsSection>
  );
}
