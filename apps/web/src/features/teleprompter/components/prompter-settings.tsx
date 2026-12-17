import { SettingsSelect } from '@app/features/settings/components/settings-select';
import {
  SettingsCard,
  SettingsRow,
  SettingsSection,
} from '@app/features/settings/primitives';
import { t } from '@app/lib/i18n';
import { Button, Slider, ToggleSwitch } from '@ui';
import { For, type JSX, Match, Show, Switch } from 'solid-js';
import {
  PEDAL_CHOICES,
  type PedalChoice,
  type PedalMap,
} from '../core/controls';
import type { PromptDisplay } from '../core/displays';
import {
  COUNTDOWNS,
  FONT_SIZE,
  MARGIN,
  MARKER,
  READING,
  SPEED,
  type TeleprompterSettings,
} from '../core/settings';
import type { PedalStatus } from '../queries/desktop-bridge';

function ValueSlider(props: {
  label: string;
  value: number;
  valueLabel: string;
  range: { min: number; max: number; step: number };
  onChange: (value: number) => void;
}) {
  return (
    <div class="flex w-56 items-center gap-3">
      <Slider
        aria-label={props.label}
        minValue={props.range.min}
        maxValue={props.range.max}
        step={props.range.step}
        value={[props.value]}
        onChange={(values) => props.onChange(values[0])}
        getValueLabel={() => props.valueLabel}
      >
        <Slider.Track>
          <Slider.Fill />
          <Slider.Thumb aria-label={props.label}>
            <Slider.Input />
          </Slider.Thumb>
        </Slider.Track>
      </Slider>
      <span class="w-8 shrink-0 text-right text-ink-muted text-sm tabular-nums">
        {props.value}
      </span>
    </div>
  );
}

/** Speed, size and countdown. */
export function TextSettings(props: {
  settings: TeleprompterSettings;
  onChange: (patch: Partial<TeleprompterSettings>) => void;
}) {
  const countdowns = () =>
    COUNTDOWNS.map((seconds) => ({
      id: String(seconds),
      name:
        seconds === 0
          ? t('teleprompter.countdownOff')
          : t('teleprompter.seconds', { count: seconds }),
    }));
  return (
    <SettingsSection title={t('teleprompter.text')}>
      <SettingsCard>
        <SettingsRow
          label={t('teleprompter.speed')}
          description={t('teleprompter.speedHint')}
          stackOnNarrow
        >
          <ValueSlider
            label={t('teleprompter.speed')}
            value={props.settings.speed}
            valueLabel={t('teleprompter.rowsPerMinute', {
              count: props.settings.speed,
            })}
            range={SPEED}
            onChange={(speed) => props.onChange({ speed })}
          />
        </SettingsRow>
        <SettingsRow label={t('teleprompter.fontSize')} stackOnNarrow>
          <ValueSlider
            label={t('teleprompter.fontSize')}
            value={props.settings.fontSize}
            valueLabel={String(props.settings.fontSize)}
            range={FONT_SIZE}
            onChange={(fontSize) => props.onChange({ fontSize })}
          />
        </SettingsRow>
        <SettingsRow label={t('teleprompter.readingLine')} stackOnNarrow>
          <ValueSlider
            label={t('teleprompter.readingLine')}
            value={props.settings.readingLine}
            valueLabel={String(props.settings.readingLine)}
            range={READING}
            onChange={(readingLine) => props.onChange({ readingLine })}
          />
        </SettingsRow>
        <SettingsRow label={t('teleprompter.margin')} stackOnNarrow>
          <ValueSlider
            label={t('teleprompter.margin')}
            value={props.settings.margin}
            valueLabel={String(props.settings.margin)}
            range={MARGIN}
            onChange={(margin) => props.onChange({ margin })}
          />
        </SettingsRow>
        <SettingsRow label={t('teleprompter.highlight')}>
          <ToggleSwitch
            size="md"
            label={t('teleprompter.highlight')}
            labelClass="sr-only"
            checked={props.settings.highlight}
            onChange={(highlight) => props.onChange({ highlight })}
          />
        </SettingsRow>
        <SettingsRow label={t('teleprompter.marker')}>
          <ToggleSwitch
            size="md"
            label={t('teleprompter.marker')}
            labelClass="sr-only"
            checked={props.settings.marker}
            onChange={(marker) => props.onChange({ marker })}
          />
        </SettingsRow>
        <Show when={props.settings.marker}>
          <SettingsRow label={t('teleprompter.markerHeight')} stackOnNarrow>
            <ValueSlider
              label={t('teleprompter.markerHeight')}
              value={props.settings.markerHeight}
              valueLabel={String(props.settings.markerHeight)}
              range={MARKER}
              onChange={(markerHeight) => props.onChange({ markerHeight })}
            />
          </SettingsRow>
        </Show>
        <SettingsRow label={t('teleprompter.countdown')}>
          <SettingsSelect
            class="w-36"
            label={t('teleprompter.countdown')}
            options={countdowns()}
            value={String(props.settings.countdown)}
            onChange={(id) => {
              const countdown = COUNTDOWNS.find(
                (value) => String(value) === id
              );
              if (countdown !== undefined) props.onChange({ countdown });
            }}
          />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
  );
}

/** The prompter window: which display, open or close, and mirroring. */
export function ScreenSettings(props: {
  settings: TeleprompterSettings;
  onChange: (patch: Partial<TeleprompterSettings>) => void;
  /** The displays to choose from; undefined where a normal window opens. */
  displays?: PromptDisplay[];
  displayId: string | undefined;
  onDisplay: (id: string) => void;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  return (
    <SettingsSection title={t('teleprompter.screen')}>
      <SettingsCard>
        <Show when={props.displays}>
          {(displays) => (
            <SettingsRow label={t('teleprompter.display')} stackOnNarrow>
              <SettingsSelect
                class="w-56"
                label={t('teleprompter.display')}
                options={displays().map((display) => ({
                  id: display.id,
                  name: t('teleprompter.displayOption', {
                    name: display.name,
                    width: String(display.width),
                    height: String(display.height),
                  }),
                }))}
                value={props.displayId}
                placeholder={t('teleprompter.chooseDisplay')}
                onChange={props.onDisplay}
              />
            </SettingsRow>
          )}
        </Show>
        <SettingsRow
          label={t('teleprompter.window')}
          description={
            props.displays ? undefined : t('teleprompter.browserWindowHint')
          }
        >
          <Show
            when={props.open}
            fallback={
              <Button
                variant="secondary"
                size="md"
                disabled={props.displays && !props.displayId}
                onClick={props.onOpen}
                data-testid="open-screen"
              >
                {t('teleprompter.openScreen')}
              </Button>
            }
          >
            <Button variant="secondary" size="md" onClick={props.onClose}>
              {t('teleprompter.closeScreen')}
            </Button>
          </Show>
        </SettingsRow>
        <SettingsRow label={t('teleprompter.mirrorX')}>
          <ToggleSwitch
            size="md"
            label={t('teleprompter.mirrorX')}
            labelClass="sr-only"
            checked={props.settings.mirrorX}
            onChange={(mirrorX) => props.onChange({ mirrorX })}
          />
        </SettingsRow>
        <SettingsRow label={t('teleprompter.mirrorY')}>
          <ToggleSwitch
            size="md"
            label={t('teleprompter.mirrorY')}
            labelClass="sr-only"
            checked={props.settings.mirrorY}
            onChange={(mirrorY) => props.onChange({ mirrorY })}
          />
        </SettingsRow>
      </SettingsCard>
    </SettingsSection>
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
export function PedalSettings(props: {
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
    <SettingsSection title={t('teleprompter.pedal')}>
      <SettingsCard>
        <SettingsRow
          label={t('teleprompter.pedalName')}
          description={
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
          }
        />
        <Show when={props.status !== undefined}>
          <For each={keys()}>
            {(name, index) => (
              <SettingsRow label={name}>
                <SettingsSelect
                  class="w-44"
                  label={name}
                  options={choices()}
                  value={props.pedal[index()]}
                  onChange={(id) => {
                    const choice = PEDAL_CHOICES.find((value) => value === id);
                    if (choice)
                      props.onChange(withKey(props.pedal, index(), choice));
                  }}
                />
              </SettingsRow>
            )}
          </For>
        </Show>
      </SettingsCard>
    </SettingsSection>
  );
}
