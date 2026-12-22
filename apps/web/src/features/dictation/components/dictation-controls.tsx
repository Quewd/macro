import { AiConsentDialog } from '@app/features/ai-consent/components/ai-consent-dialog';
import type { AiConsentGate } from '@app/features/ai-consent/primitives/create-ai-consent-gate';
import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import MicrophoneIcon from '@icon/system/regular/microphone.svg?component-solid';
import type { VoiceMode } from '@app/features/yap/mode';
import { makePersistedState } from '@app/lib/persistence';
import { Button } from '@ui';
import { CheckIcon, YapIcon } from '@ui/icons';
import { createSignal, Show } from 'solid-js';
import { match } from 'ts-pattern';
import { isDictationAvailable } from '../availability';
import { modeHintKey, parseModeHintUses, showModeHint } from '../core/mode-hint';
import type { DictationController } from '../core/types';
import { formatRecordingTime } from '../core/voice-memo';
import { ComposerFeedback } from './composer-feedback';
import {
  FailureMark,
  PanelFailure,
  PrimaryAction,
  RecordingPanel,
  RetryIcon,
} from './recording-panel';
import { VolumeTimeline } from './volume-timeline';

/** The mic: dictates the words as spoken. Yap is the wave button. */
export function DictationButton(props: {
  dictation: DictationController;
  disabled?: boolean;
  /** Offer the mic on touch devices too (iQ's composers). */
  allowTouch?: boolean;
}) {
  return (
    <Show when={isDictationAvailable({ allowTouch: props.allowTouch })}>
      <Button
        aria-label={props.dictation.label()}
        variant="ghost"
        size="icon-md"
        class="text-composer-ink"
        tooltip={props.dictation.label()}
        disabled={props.disabled || props.dictation.disabled()}
        onClick={() => fireAndForget(props.dictation.start(), 'dictation')}
      >
        <MicrophoneIcon class="size-5 touch:size-6 shrink-0 pointer-events-none" />
      </Button>
    </Show>
  );
}

/**
 * Which button started the recording, at a glance: a mic for your exact
 * words, the blue wave for Yap. The first few recordings in a mode also name
 * it in words; after that the icon is enough.
 */
function ModeMark(props: { mode: VoiceMode }) {
  const key = () => modeHintKey(props.mode);
  const [uses, setUses] = makePersistedState(createSignal(0), {
    storages: {
      restore: () => parseModeHintUses(localStorage.getItem(key())),
      write: (value) => localStorage.setItem(key(), String(value)),
    },
  });
  // Shown for this recording; counting it must not hide it mid-recording.
  const named = showModeHint(uses());
  setUses(uses() + 1);
  const yap = () => props.mode !== 'plain';
  return (
    <span
      data-voice-mode={props.mode}
      class="flex shrink-0 items-center gap-1.5 text-xs font-medium"
      classList={{ 'text-accent-ink': yap(), 'text-ink-muted': !yap() }}
    >
      <Show
        when={yap()}
        fallback={<MicrophoneIcon class="size-4 shrink-0" />}
      >
        <YapIcon class="size-4 shrink-0" />
      </Show>
      <Show when={named}>
        <span class="whitespace-nowrap">
          {yap() ? t('dictation.modeYapShort') : t('dictation.modePlainShort')}
        </span>
      </Show>
    </span>
  );
}

export function DictationPanel(props: {
  dictation: DictationController & { mode?: () => VoiceMode };
  /** Corner override, e.g. the phone pill's radius. */
  class?: string;
}) {
  const phase = () => props.dictation.phase();
  // A failed transcription keeps the recording; the action retries it.
  const failure = () =>
    phase() === 'review' && props.dictation.messageTone() === 'error'
      ? props.dictation.message()
      : '';
  const confirm = () => fireAndForget(props.dictation.confirm(), 'dictation');
  const status = () =>
    match(phase())
      .with('starting', () => t('dictation.starting'))
      .with('finishing', () => t('dictation.transcribing'))
      .with('review', () =>
        !failure() && props.dictation.limitReached()
          ? t('dictation.limitReached')
          : undefined
      )
      .with('listening', 'idle', 'unavailable', () => undefined)
      .exhaustive();
  const time = () =>
    (phase() === 'listening' || phase() === 'review') && !failure()
      ? formatRecordingTime(props.dictation.elapsedMs())
      : undefined;

  return (
    <Show when={props.dictation.active()}>
      <RecordingPanel
        label={t('dictation.panel')}
        class={props.class}
        phase={`${phase()}:${failure() ? 'failed' : ''}`}
        cancelLabel={t('dictation.cancel')}
        onCancel={props.dictation.cancel}
        mark={
          <Show
            when={failure()}
            fallback={<ModeMark mode={props.dictation.mode?.() ?? 'plain'} />}
          >
            <FailureMark />
          </Show>
        }
        status={status()}
        failure={failure() || undefined}
        time={time()}
        onPrimary={confirm}
        primaryInert={phase() === 'starting' || phase() === 'finishing'}
        primary={
          <PrimaryAction
            label={failure() ? t('dictation.retry') : t('dictation.confirm')}
            busy={phase() === 'finishing'}
            unavailable={phase() === 'starting'}
            onClick={confirm}
          >
            <Show
              when={failure()}
              fallback={
                <CheckIcon class="size-5 touch:size-6 shrink-0 pointer-events-none" />
              }
            >
              <RetryIcon />
            </Show>
          </PrimaryAction>
        }
      >
        <Show
          when={failure()}
          fallback={
            <Show when={props.dictation.volumeHistory().length > 0}>
              <VolumeTimeline
                levels={props.dictation.volumeHistory()}
                live={phase() === 'listening'}
              />
            </Show>
          }
        >
          {(text) => <PanelFailure text={text()} />}
        </Show>
      </RecordingPanel>
    </Show>
  );
}

/** The last attempt's note; the open panel speaks for itself. */
export function DictationFeedback(props: { dictation: DictationController }) {
  return (
    <ComposerFeedback
      text={props.dictation.active() ? '' : props.dictation.message()}
      tone={props.dictation.messageTone()}
    />
  );
}

/**
 * The "Before you use AI" notice for a composer's mic and Yap wave, mounted
 * only while it asks. Until the account agrees, a tap records nothing.
 */
export function DictationConsent(props: {
  dictation: { consent?: AiConsentGate };
}) {
  return (
    <Show when={props.dictation.consent?.open() && props.dictation.consent}>
      {(gate) => <AiConsentDialog gate={gate()} />}
    </Show>
  );
}
