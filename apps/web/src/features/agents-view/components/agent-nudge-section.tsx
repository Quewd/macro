import {
  SettingsCard,
  SettingsRow,
  SettingsSection,
} from '@app/features/settings/primitives';
import { For } from 'solid-js';
import { NUDGE_DELAY_CHOICES } from '../core/session-attention';

function choiceName(minutes: number): string {
  if (minutes === 0) return 'Never';
  if (minutes < 60) return `After ${minutes} minutes`;
  const hours = minutes / 60;
  return `After ${hours} hour${hours === 1 ? '' : 's'}`;
}

/** How long a stopped agent session waits before one desktop nudge. */
export function AgentNudgeSection(props: {
  minutes: number;
  onChange: (minutes: number) => void;
}) {
  return (
    <SettingsSection
      title="Agent sessions"
      description="When a question or permission needs you, you hear at once. When an agent just stops, it goes to Waiting on you and nudges you once if you haven't opened it. Mute a session to silence it. Saved on this device."
    >
      <SettingsCard>
        <SettingsRow
          stackOnNarrow
          label="Nudge about stopped sessions"
          description="Nothing else about a session notifies: not messages, tool calls or progress."
        >
          <select
            aria-label="Nudge about stopped sessions"
            class="settings-input w-44"
            value={String(props.minutes)}
            onChange={(event) => {
              const minutes = Number(event.currentTarget.value);
              if (!Number.isInteger(minutes)) return;
              props.onChange(minutes);
            }}
          >
            <For each={NUDGE_DELAY_CHOICES}>
              {(minutes) => (
                <option value={String(minutes)}>{choiceName(minutes)}</option>
              )}
            </For>
          </select>
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  );
}
