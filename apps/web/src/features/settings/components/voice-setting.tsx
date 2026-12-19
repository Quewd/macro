import {
  localReadiness,
  prepareLocalModel,
} from '@app/features/dictation/browser/local-transcribe';
import {
  clearDictationHistory,
  dictationHistory,
  dictationHistoryOn,
  removeDictation,
  setDictationHistoryOn,
} from '@app/features/dictation/history';
import {
  dictionaryText,
  HOLD_TO_TALK_KEYS,
  holdToTalkKey,
  onDeviceDictation,
  pasteIntoOtherApps,
  SPOKEN_LANGUAGES,
  setDictionaryText,
  setHoldToTalkKey,
  setOnDeviceDictation,
  setPasteIntoOtherApps,
  setSnippetsText,
  setSpokenLanguage,
  setTranslateTo,
  setVoiceTone,
  snippetsText,
  spokenLanguage,
  TONES,
  translateTo,
  voiceTone,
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
          label="Tone for Yap"
          description="How Yap words your dictation. Default is the fewest words."
        >
          <select
            class="rounded-md border border-edge bg-menu px-2 py-1 text-sm text-ink"
            aria-label="Tone for Yap"
            value={voiceTone()}
            onChange={(event) => setVoiceTone(event.currentTarget.value)}
          >
            <option value="">Default</option>
            <For each={TONES}>
              {([id, name]) => <option value={id}>{name}</option>}
            </For>
          </select>
        </SettingsRow>
        <SettingsRow
          label="Translate dictation to"
          description="Speak in your language, get text in another. Names, figures, times and links are checked; the meaning of each sentence is not, so read it before sending. Needs a rewrite model, so it also applies in Plain mode."
        >
          <select
            class="rounded-md border border-edge bg-menu px-2 py-1 text-sm text-ink"
            aria-label="Translate dictation to"
            value={translateTo()}
            onChange={(event) => setTranslateTo(event.currentTarget.value)}
          >
            <option value="">Off</option>
            <For each={SPOKEN_LANGUAGES}>
              {([, name]) => <option value={name}>{name}</option>}
            </For>
          </select>
        </SettingsRow>
        <SettingsRow
          label="Dictionary"
          description="Names and terms to spell your way, one per line. Saved to your account, so it follows you to every device. Fixes what speech gets wrong, and Yap and Assist keep these spellings."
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
          description="Say a trigger, get saved text. One per line: trigger => text. Saved to your account."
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
        <SettingsRow
          label="Dictation history"
          description="Keep the text of your last 50 dictations on this device, never audio, so a lost draft can be copied back. Off erases it."
        >
          <ToggleSwitch
            size="md"
            label="Dictation history"
            labelClass="sr-only"
            checked={dictationHistoryOn()}
            onChange={setDictationHistoryOn}
          />
        </SettingsRow>
        <Show when={dictationHistoryOn() && dictationHistory().length > 0}>
          <div class="px-4 py-3" data-dictation-history>
            <div class="mb-2 flex items-center justify-between">
              <span class="text-xs text-ink-muted">Recent dictations</span>
              <button
                type="button"
                class="text-xs text-ink-muted underline"
                onClick={clearDictationHistory}
              >
                Clear all
              </button>
            </div>
            <ul class="flex flex-col gap-2">
              <For each={dictationHistory()}>
                {(entry) => (
                  <li class="flex items-start gap-2 text-sm">
                    <span class="min-w-0 flex-1 break-words">{entry.text}</span>
                    <button
                      type="button"
                      class="shrink-0 text-xs underline"
                      onClick={() =>
                        fireAndForget(
                          navigator.clipboard.writeText(entry.text),
                          'dictation-history-copy'
                        )
                      }
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      class="shrink-0 text-xs text-ink-muted underline"
                      onClick={() => removeDictation(entry.id)}
                    >
                      Delete
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </div>
        </Show>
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
          <SettingsRow
            label="Dictate into other apps"
            description="With the hold-to-talk key, your words are typed into the field you are in, in any app. Needs the macOS Accessibility permission; your clipboard text is put back afterwards."
          >
            <ToggleSwitch
              size="md"
              label="Dictate into other apps"
              labelClass="sr-only"
              checked={pasteIntoOtherApps()}
              disabled={!holdToTalkKey()}
              onChange={setPasteIntoOtherApps}
            />
          </SettingsRow>
        </Show>
      </SettingsCard>
    </SettingsSection>
  );
}
