import WaveformIcon from '@icon/system/regular/waveform.svg';
import { Button, cn } from '@ui';
import type { VoiceMode } from '../voice-mode';

/**
 * The round voice button an empty composer shows in Send's place, as the
 * waveform button in ChatGPT and Codex. Typing swaps it back for Send.
 */
export function VoiceModeButton(props: {
  voice: VoiceMode;
  disabled?: boolean;
}) {
  const label = () =>
    props.voice.listening() ? 'Stop and send' : 'Talk to iQ (voice mode)';
  return (
    <Button
      variant="primary"
      finish="flat"
      size="icon-md"
      data-voice-mode=""
      data-listening={props.voice.listening() ? '' : undefined}
      aria-label={label()}
      aria-pressed={props.voice.listening()}
      tooltip={label()}
      disabled={props.disabled}
      class={cn(
        'quewd-send-blue border-0 rounded-full',
        'transition-transform ease-in-out duration-150 active:not-disabled:scale-95',
        'data-disabled:opacity-80 data-disabled:text-on-accent!',
        props.voice.listening() &&
          'motion-safe:animate-pulse ring-4 ring-(--quewd-brand-cyan)/30'
      )}
      onClick={() => props.voice.toggle()}
    >
      <WaveformIcon class="size-5 shrink-0 touch:size-6" />
    </Button>
  );
}
