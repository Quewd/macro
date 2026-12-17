import { t } from '@app/lib/i18n';
import ToBottomIcon from '@icon/system/regular/arrow-line-down.svg';
import ToTopIcon from '@icon/system/regular/arrow-line-up.svg';
import CenterIcon from '@icon/system/regular/arrows-in-line-horizontal.svg';
import InfoIcon from '@icon/system/regular/info.svg';
import { cn } from '@ui/utils/classname';
import { createSignal, For, type JSX, Match, Show, Switch } from 'solid-js';
import {
  PEDAL_CHOICES,
  type PedalChoice,
  type PedalMap,
} from '../core/controls';
import type { PromptDisplay } from '../core/displays';
import {
  COUNTDOWNS,
  FONTS,
  POINTERS,
  RANGES,
  SCROLL_MODES,
  type TeleprompterSettings,
} from '../core/settings';
import type { VoiceStatus } from '../primitives/create-voice-sync';
import type { PedalStatus } from '../queries/desktop-bridge';
import {
  Row,
  Section,
  Segmented,
  Select,
  SliderRow,
  Swatch,
  Toggle,
  ToolButton,
} from './controls';
import { PointerMark } from './pointer-mark';

type Change = (patch: Partial<TeleprompterSettings>) => void;
type Numeric = keyof typeof RANGES & keyof TeleprompterSettings;

interface Props {
  settings: TeleprompterSettings;
  onChange: Change;
}

/** A slider row for one numeric setting. */
function Setting(props: Props & { of: Numeric; label: string; unit?: string }) {
  return (
    <SliderRow
      label={props.label}
      value={props.settings[props.of]}
      range={RANGES[props.of]}
      unit={props.unit ?? '%'}
      onChange={(value) => props.onChange({ [props.of]: value })}
    />
  );
}

/** The output: which display, on or off, and how its picture is turned. */
export function DisplaySection(
  props: Props & {
    /** The displays to choose from; undefined where a normal window opens. */
    displays?: PromptDisplay[];
    displayId: string | undefined;
    onDisplay: (id: string) => void;
    open: boolean;
    onPower: (on: boolean) => void;
  }
) {
  const outputs = () =>
    props.displays?.map(({ id, name }) => ({ id, name })) ?? [
      { id: 'window', name: t('teleprompter.newWindow') },
    ];
  return (
    <Section title={t('teleprompter.display')}>
      <Row label={t('teleprompter.output')}>
        <Select
          label={t('teleprompter.output')}
          options={outputs()}
          value={props.displays ? props.displayId : 'window'}
          placeholder={t('teleprompter.chooseDisplay')}
          onChange={(id) => props.displays && props.onDisplay(id)}
        />
      </Row>
      <Toggle
        label={t('teleprompter.power')}
        checked={props.open}
        disabled={props.displays && !props.displayId}
        onChange={props.onPower}
        testId="screen-power"
      />
      <Show when={!props.displays}>
        <p class="text-(--tp-muted) text-[11px]">
          {t('teleprompter.browserWindowHint')}
        </p>
      </Show>
      <Toggle
        label={t('teleprompter.mirrorX')}
        checked={props.settings.mirrorX}
        onChange={(mirrorX) => props.onChange({ mirrorX })}
      />
      <Row label={t('teleprompter.orientation')}>
        <Select
          label={t('teleprompter.orientation')}
          value={props.settings.mirrorY ? 'flipped' : 'standard'}
          options={[
            { id: 'standard', name: t('teleprompter.standard') },
            { id: 'flipped', name: t('teleprompter.mirrorY') },
          ]}
          onChange={(id) => props.onChange({ mirrorY: id === 'flipped' })}
        />
      </Row>
      <Setting
        {...props}
        of="brightness"
        label={t('teleprompter.brightness')}
      />
      <Setting {...props} of="contrast" label={t('teleprompter.contrast')} />
    </Section>
  );
}

export function AppearanceSection(props: Props) {
  return (
    <Section title={t('teleprompter.appearance')}>
      <Row label={t('teleprompter.font')}>
        <Select
          label={t('teleprompter.font')}
          value={props.settings.font}
          options={FONTS.map((font) => ({ id: font, name: font }))}
          onChange={(id) => {
            const font = FONTS.find((value) => value === id);
            if (font) props.onChange({ font });
          }}
        />
      </Row>
      <Setting
        {...props}
        of="textSize"
        label={t('teleprompter.fontSize')}
        unit="pt"
      />
      <Setting {...props} of="marginX" label={t('teleprompter.marginX')} />
      <Setting {...props} of="marginY" label={t('teleprompter.marginY')} />
      <Setting
        {...props}
        of="lineSpacing"
        label={t('teleprompter.lineSpacing')}
      />
      <Swatch
        label={t('teleprompter.textColor')}
        value={props.settings.textColor}
        onChange={(textColor) => props.onChange({ textColor })}
      />
      <Swatch
        label={t('teleprompter.background')}
        value={props.settings.background}
        onChange={(background) => props.onChange({ background })}
      />
      <Setting {...props} of="textOpacity" label={t('teleprompter.opacity')} />
    </Section>
  );
}

const READING_PRESETS = [
  { value: 0, key: 'readingBottom', icon: ToBottomIcon },
  { value: 33, key: 'readingCenter', icon: CenterIcon },
  { value: 100, key: 'readingTop', icon: ToTopIcon },
] as const;

export function ScrollingSection(
  props: Props & {
    voice: VoiceStatus;
    onMode: (mode: 'constant' | 'voice') => void;
  }
) {
  const countdowns = () =>
    COUNTDOWNS.map((seconds) => ({
      id: String(seconds),
      name:
        seconds === 0
          ? t('teleprompter.countdownOff')
          : t('teleprompter.seconds', { count: seconds }),
    }));
  const [info, setInfo] = createSignal(false);
  return (
    <Section title={t('teleprompter.scrolling')}>
      <Row label={t('teleprompter.mode')}>
        <Segmented
          label={t('teleprompter.mode')}
          value={props.settings.mode}
          options={SCROLL_MODES.map((mode) => ({
            id: mode,
            name: t(`teleprompter.mode_${mode}`),
          }))}
          onChange={props.onMode}
        />
        <ToolButton
          label={t('teleprompter.voiceInfo')}
          onClick={() => setInfo((open) => !open)}
          active={info()}
          class="-ml-1 size-6 shrink-0"
        >
          <InfoIcon class="size-4" />
        </ToolButton>
      </Row>
      <Show when={info()}>
        <p class="text-(--tp-muted) text-[11px]">
          {t('teleprompter.voiceAbout')}
        </p>
      </Show>
      <Show when={props.settings.mode === 'voice'}>
        <p class="text-(--tp-muted) text-[11px]" data-testid="voice-status">
          {t(`teleprompter.voice_${props.voice}`)}
        </p>
      </Show>
      <Toggle
        label={t('teleprompter.autoChapter')}
        checked={props.settings.autoChapter}
        onChange={(autoChapter) => props.onChange({ autoChapter })}
      />
      <Setting
        {...props}
        of="scrollSpeed"
        label={t('teleprompter.scrollSpeed')}
      />
      <Toggle
        label={t('teleprompter.autoLoop')}
        checked={props.settings.autoLoop}
        onChange={(autoLoop) => props.onChange({ autoLoop })}
      />
      <Setting
        {...props}
        of="readingPosition"
        label={t('teleprompter.readingPosition')}
      />
      <div class="ml-[7rem] flex justify-between">
        <For each={READING_PRESETS}>
          {(preset) => (
            <ToolButton
              label={t(`teleprompter.${preset.key}`)}
              onClick={() => props.onChange({ readingPosition: preset.value })}
              class="size-7"
            >
              <preset.icon
                class={cn(
                  'size-4',
                  preset.key === 'readingCenter' && 'rotate-90'
                )}
              />
            </ToolButton>
          )}
        </For>
      </div>
      <Toggle
        label={t('teleprompter.highlight')}
        checked={props.settings.highlight}
        onChange={(highlight) => props.onChange({ highlight })}
      />
      <Row label={t('teleprompter.countdown')}>
        <Select
          label={t('teleprompter.countdown')}
          options={countdowns()}
          value={String(props.settings.countdown)}
          onChange={(id) => {
            const countdown = COUNTDOWNS.find((value) => String(value) === id);
            if (countdown !== undefined) props.onChange({ countdown });
          }}
        />
      </Row>
    </Section>
  );
}

/** A small picture of the page to drag the pointer around in. */
function PositionBox(props: Props) {
  const place = (event: PointerEvent & { currentTarget: HTMLElement }) => {
    const box = event.currentTarget.getBoundingClientRect();
    const percent = (value: number, range: { min: number; max: number }) =>
      Math.round(Math.min(range.max, Math.max(range.min, value * 100)));
    props.onChange({
      pointerX: percent(
        (event.clientX - box.left) / box.width,
        RANGES.pointerX
      ),
      pointerY: percent(
        (event.clientY - box.top) / box.height,
        RANGES.pointerY
      ),
    });
  };
  return (
    <div
      class="relative aspect-video w-full touch-none cursor-crosshair overflow-hidden rounded-md border border-(--tp-line) bg-[black]"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        place(event);
      }}
      onPointerMove={(event) => {
        if (event.buttons === 1) place(event);
      }}
      data-testid="pointer-position"
    >
      <span
        class="pointer-events-none absolute size-7 -translate-x-1/2 -translate-y-1/2"
        style={{
          left: `${props.settings.pointerX}%`,
          top: `${props.settings.pointerY}%`,
          color: props.settings.pointerColor,
        }}
      >
        <PointerMark pointer={props.settings.pointer} class="size-full" />
      </span>
    </div>
  );
}

export function OverlaySection(props: Props) {
  return (
    <Section title={t('teleprompter.overlays')}>
      <Toggle
        label={t('teleprompter.showOverlay')}
        checked={props.settings.overlay}
        onChange={(overlay) => props.onChange({ overlay })}
      />
      <Row label={t('teleprompter.pointer')}>
        <div class="flex w-full flex-col overflow-hidden rounded-md border border-(--tp-line) bg-(--tp-field)">
          <For each={POINTERS}>
            {(pointer) => (
              <button
                type="button"
                aria-pressed={props.settings.pointer === pointer}
                onClick={() => props.onChange({ pointer })}
                class={cn(
                  'flex h-7 items-center gap-2 px-2 text-left text-(--tp-ink) text-xs outline-none focus-visible:bg-(--tp-raised)',
                  props.settings.pointer === pointer &&
                    'bg-(--tp-blue) focus-visible:bg-(--tp-blue)'
                )}
              >
                <PointerMark pointer={pointer} class="size-3.5" />
                {t(`teleprompter.pointer_${pointer}`)}
              </button>
            )}
          </For>
        </div>
      </Row>
      <Swatch
        label={t('teleprompter.color')}
        value={props.settings.pointerColor}
        onChange={(pointerColor) => props.onChange({ pointerColor })}
      />
      <Setting
        {...props}
        of="pointerOpacity"
        label={t('teleprompter.opacity')}
      />
      <Row label={t('teleprompter.position')}>
        <PositionBox {...props} />
      </Row>
    </Section>
  );
}

const withKey = (
  pedal: PedalMap,
  key: number,
  choice: PedalChoice
): PedalMap => [
  key === 0 ? choice : pedal[0],
  key === 1 ? choice : pedal[1],
  key === 2 ? choice : pedal[2],
];

/** The pedal's state and what its three keys do. */
export function PedalSection(props: {
  pedal: PedalMap;
  onChange: (pedal: PedalMap) => void;
  /** Undefined where only pedals that type keys work. */
  status?: PedalStatus | 'failed';
}) {
  const choices = () =>
    PEDAL_CHOICES.map((choice) => ({
      id: choice,
      name: t(`teleprompter.action_${choice}`),
    }));
  const keys = () => [
    t('teleprompter.pedalLeft'),
    t('teleprompter.pedalMiddle'),
    t('teleprompter.pedalRight'),
  ];
  const message = (text: string): JSX.Element => (
    <span data-testid="pedal-status">{text}</span>
  );
  return (
    <Section title={t('teleprompter.pedal')}>
      <p class="text-(--tp-muted) text-xs">
        <Switch fallback={message(t('teleprompter.pedalDesktopOnly'))}>
          <Match when={props.status === 'connected'}>
            {message(t('teleprompter.pedalConnected'))}
          </Match>
          <Match when={props.status === 'busy'}>
            {message(t('teleprompter.pedalBusy'))}
          </Match>
          <Match when={props.status === 'denied'}>
            {message(t('teleprompter.pedalDenied'))}
          </Match>
          <Match when={props.status === 'missing'}>
            {message(t('teleprompter.pedalMissing'))}
          </Match>
          <Match when={props.status === 'failed'}>
            {message(t('teleprompter.pedalFailed'))}
          </Match>
        </Switch>
      </p>
      <Show when={props.status !== undefined}>
        <For each={keys()}>
          {(name, index) => (
            <Row label={name}>
              <Select
                label={name}
                options={choices()}
                value={props.pedal[index()]}
                onChange={(id) => {
                  const choice = PEDAL_CHOICES.find((value) => value === id);
                  if (choice)
                    props.onChange(withKey(props.pedal, index(), choice));
                }}
              />
            </Row>
          )}
        </For>
      </Show>
    </Section>
  );
}
