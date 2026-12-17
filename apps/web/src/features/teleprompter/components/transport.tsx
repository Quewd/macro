import { t } from '@app/lib/i18n';
import ForwardIcon from '@icon/system/regular/arrow-line-down.svg';
import BackIcon from '@icon/system/regular/arrow-line-up.svg';
import MicIcon from '@icon/system/regular/microphone.svg';
import PauseIcon from '@icon/system/regular/pause.svg';
import PlayIcon from '@icon/system/regular/play.svg';
import PanelIcon from '@icon/system/regular/sidebar-simple.svg';
import TextSizeIcon from '@icon/system/regular/text-aa.svg';
import { cn } from '@ui/utils/classname';
import { Show } from 'solid-js';
import type { Action } from '../core/controls';
import { RANGES } from '../core/settings';
import { SLIDER, ToolButton } from './controls';

/** Minutes and seconds, such as 2:05. */
function formatClock(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const rest = String(seconds % 60).padStart(2, '0');
  return `${Math.floor(seconds / 60)}:${rest}`;
}

/** The bottom bar: editor text size, back, play, forward and Voice Sync. */
export function Transport(props: {
  playing: boolean;
  disabled: boolean;
  remainingMs: number;
  editorSize: number;
  onEditorSize: (size: number) => void;
  voice: boolean;
  onVoice: (on: boolean) => void;
  onAction: (action: Action) => void;
  onPanel: () => void;
}) {
  return (
    <div class="flex h-14 shrink-0 items-center gap-2 border-(--tp-line) border-t bg-(--tp-panel) px-3">
      <div class="flex min-w-0 flex-1 items-center gap-2 text-(--tp-muted)">
        <ToolButton label={t('teleprompter.panel')} onClick={props.onPanel}>
          <PanelIcon class="size-4" />
        </ToolButton>
        <TextSizeIcon class="size-4 shrink-0" />
        <input
          type="range"
          aria-label={t('teleprompter.editorSize')}
          min={RANGES.editorSize.min}
          max={RANGES.editorSize.max}
          value={props.editorSize}
          onInput={(event) =>
            props.onEditorSize(event.currentTarget.valueAsNumber)
          }
          class={cn(SLIDER, 'w-24')}
        />
      </div>
      <ToolButton
        label={t('teleprompter.action_back')}
        disabled={props.disabled}
        onClick={() => props.onAction('back')}
      >
        <BackIcon class="size-5 -rotate-90" />
      </ToolButton>
      <ToolButton
        label={props.playing ? t('teleprompter.pause') : t('teleprompter.play')}
        disabled={props.disabled}
        onClick={() => props.onAction('toggle')}
        testId="prompter-toggle"
        class="size-11 rounded-full bg-(--tp-blue) not-touch:hover:bg-(--tp-blue)"
      >
        <Show when={props.playing} fallback={<PlayIcon class="size-5" />}>
          <PauseIcon class="size-5" />
        </Show>
      </ToolButton>
      <ToolButton
        label={t('teleprompter.action_forward')}
        disabled={props.disabled}
        onClick={() => props.onAction('forward')}
      >
        <ForwardIcon class="size-5 -rotate-90" />
      </ToolButton>
      <div class="flex min-w-0 flex-1 items-center justify-end gap-2">
        <span class="truncate text-(--tp-muted) text-xs tabular-nums">
          {t('teleprompter.left', { time: formatClock(props.remainingMs) })}
        </span>
        <ToolButton
          label={t('teleprompter.voiceSync')}
          active={props.voice}
          onClick={() => props.onVoice(!props.voice)}
        >
          <MicIcon class="size-5" />
        </ToolButton>
      </div>
    </div>
  );
}
