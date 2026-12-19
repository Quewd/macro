import {
  localReadiness,
  prepareLocalModel,
} from '@app/features/dictation/browser/local-transcribe';
import {
  dictionaryText,
  HOLD_TO_TALK_KEYS,
  holdToTalkKey,
  onDeviceDictation,
  SPOKEN_LANGUAGES,
  setDictionaryText,
  setHoldToTalkKey,
  setOnDeviceDictation,
  setSnippetsText,
  setSpokenLanguage,
  snippetsText,
  spokenLanguage,
} from '@app/features/dictation/settings';
import { assistAutoSend, setAssistAutoSend } from '@app/features/yap/mode';
import { toast } from '@core/component/Toast/Toast';
import { fireAndForget } from '@core/util/fireAndForget';
import { isMacDesktopPlatform } from '@core/util/platform';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ToggleSwitch } from '@ui';
import {
  createResource,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from 'solid-js';
import { SettingsCard, SettingsRow, SettingsSection } from '../primitives';

/**
 * Voice in iQ: what Assist does with a finished prompt, and, on the Mac app,
 * on-device transcription and the global hold-to-talk key. Both desktop
 * features are off until chosen here.
 */
export function VoiceSetting() {
  const desktop = isMacDesktopPlatform();
  const [progress, setProgress] = createSignal<number>();
  const [readiness, { refetch }] = createResource(localReadiness);

  onMount(() => {
    if (!desktop) return;
    const unlisten = listen<number>('local-dictation-download', (event) =>
      setProgress(event.payload)
    );
    onCleanup(() =>
      fireAndForget(
        unlisten.then((stop) => stop()),
        'voice'
      )
    );
  });

  const toggleOnDevice = async (on: boolean) => {
    if (!on) {
      setOnDeviceDictation(false);
      return;
    }
    setProgress(0);
    try {
      await prepareLocalModel();
      setOnDeviceDictation(true);
    } catch (error) {
      setOnDeviceDictation(false);
      toast.failure(
        `Could not download the speech model: ${error instanceof Error ? error.message : String(error)}`
      );
    } finally {
      setProgress(undefined);
      await refetch();
    }
  };

  const chooseKey = async (accelerator: string) => {
    try {
      await invoke('hold_to_talk_set', { accelerator: accelerator || null });
      setHoldToTalkKey(accelerator);
    } catch (error) {
      setHoldToTalkKey('');
      toast.failure(
        `That key is not available: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  };

  return (
    <SettingsSection
      title="Voice"
      description="Speak to iQ in Plain, Yap or Assist mode from the microphone next to the composer."
    >
      <SettingsCard>
        <SettingsRow
          label="Send Assist prompts automatically"
          description="Off: Assist fills the box and you press send. On: the structured prompt goes to iQ right away."
        >
          <ToggleSwitch
            size="md"
            label="Send Assist prompts automatically"
            labelClass="sr-only"
            checked={assistAutoSend()}
            onChange={setAssistAutoSend}
          />
        </SettingsRow>
        <SettingsRow
          label="Spoken language"
          description="Auto follows your browser. The on-device model reads English only; other languages use cloud transcription."
        >
          <select
            class="rounded-md border border-edge bg-menu px-2 py-1 text-sm text-ink"
            aria-label="Spoken language"
            value={spokenLanguage()}
            onChange={(event) => setSpokenLanguage(event.currentTarget.value)}
          >
            <option value="auto">Auto</option>
            <For each={SPOKEN_LANGUAGES}>
              {([tag, name]) => <option value={tag}>{name}</option>}
            </For>
          </select>
        </SettingsRow>
        <SettingsRow
          label="Dictionary"
          description="Names and terms to spell your way, one per line. Kept on this device. Fixes what speech gets wrong, and Yap and Assist keep these spellings."
          align="start"
        >
          <textarea
            class="h-24 w-64 rounded-md border border-edge bg-menu p-2 text-sm text-ink"
            aria-label="Dictionary"
            placeholder={'Quewd\nOpenWhispr'}
            value={dictionaryText()}
            onInput={(event) => setDictionaryText(event.currentTarget.value)}
          />
        </SettingsRow>
        <SettingsRow
          label="Snippets"
          description="Say a trigger, get saved text. One per line: trigger => text. Kept on this device."
          align="start"
        >
          <textarea
            class="h-24 w-64 rounded-md border border-edge bg-menu p-2 text-sm text-ink"
            aria-label="Snippets"
            placeholder="cal link => https://cal.com/you/30"
            value={snippetsText()}
            onInput={(event) => setSnippetsText(event.currentTarget.value)}
          />
        </SettingsRow>
        <Show when={desktop && readiness() !== 'unsupported'}>
          <SettingsRow
            label="Transcribe on this Mac"
            description={
              progress() !== undefined
                ? `Downloading the speech model… ${progress()}%`
                : 'While this is on, English speech is transcribed on this Mac and stays here; other languages use cloud transcription. Turning it on downloads a 135 MB model once.'
            }
          >
            <ToggleSwitch
              size="md"
              label="Transcribe on this Mac"
              labelClass="sr-only"
              checked={onDeviceDictation()}
              disabled={progress() !== undefined}
              onChange={(on) =>
                fireAndForget(toggleOnDevice(on), 'voice-on-device')
              }
            />
          </SettingsRow>
        </Show>
        <Show when={desktop}>
          <SettingsRow
            label="Hold-to-talk key"
            description="Hold it in any app to dictate into the last composer you used. Pick a key macOS is not using for something else."
          >
            <select
              class="rounded-md border border-edge bg-menu px-2 py-1 text-sm text-ink"
              aria-label="Hold-to-talk key"
              value={holdToTalkKey()}
              onChange={(event) =>
                fireAndForget(chooseKey(event.currentTarget.value), 'voice-key')
              }
            >
              <option value="">Off</option>
              <For each={HOLD_TO_TALK_KEYS}>
                {(key) => (
                  <option value={key}>{key.replace('Alt', 'Option')}</option>
                )}
              </For>
            </select>
          </SettingsRow>
        </Show>
      </SettingsCard>
    </SettingsSection>
  );
}
