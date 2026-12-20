import { AiConsentDialog } from '@app/features/ai-consent/components/ai-consent-dialog';
import type { AiConsentGate } from '@app/features/ai-consent/primitives/create-ai-consent-gate';
import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import MicrophoneIcon from '@icon/system/regular/microphone.svg?component-solid';
import TextAaIcon from '@icon/system/regular/text-aa.svg?component-solid';
import { Button } from '@ui';
import { CheckIcon } from '@ui/icons';
import { Show } from 'solid-js';
import { match } from 'ts-pattern';
import { isDictationAvailable } from '../availability';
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

export function DictationPanel(props: { dictation: DictationController }) {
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
        phase={`${phase()}:${failure() ? 'failed' : ''}`}
        cancelLabel={t('dictation.cancel')}
        onCancel={props.dictation.cancel}
        mark={
          <Show
            when={failure()}
            fallback={<TextAaIcon class="size-4 text-ink-muted" />}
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
              <VolumeTimeline levels={props.dictation.volumeHistory()} />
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
