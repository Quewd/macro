import { t } from '@app/lib/i18n';
import { cn } from '@ui';
import { For, type JSX } from 'solid-js';
import { IQMascot, IQMascotFace } from './IQMascot';
import {
  ANIMALS,
  CHARACTERS,
  FACE_NAMES,
  FORMS,
  GEAR,
  type Mascot,
} from './mascot';

function Chip(props: { on: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={props.on}
      onClick={() => props.onClick()}
      class={cn(
        'h-8 shrink-0 cursor-pointer whitespace-nowrap rounded-full border px-3 text-[13px] font-semibold active:scale-[.94]',
        props.on
          ? 'border-ink bg-ink text-panel'
          : 'border-edge bg-transparent text-ink hover:bg-hover'
      )}
    >
      {props.children}
    </button>
  );
}

function Row(props: { label: string; children: JSX.Element }) {
  return (
    <div class="flex flex-col gap-2">
      <div class="text-[11px] font-semibold uppercase tracking-[.14em] text-ink-muted">
        {props.label}
      </div>
      <div class="flex flex-wrap gap-2">{props.children}</div>
    </div>
  );
}

/**
 * Eric's "Build your own" panel: iQ on the left, and every choice on the
 * right. Each pick is saved as it is made.
 */
export function IQMascotPicker(props: {
  mascot: Mascot;
  onChange: (change: Partial<Mascot>) => void;
}) {
  const toggleGear = (gear: Mascot['gear'][number]) =>
    props.onChange({
      gear: props.mascot.gear.includes(gear)
        ? props.mascot.gear.filter((g) => g !== gear)
        : [...props.mascot.gear, gear],
    });
  return (
    <div data-iq-picker class="flex flex-wrap overflow-hidden rounded-[21.6px]">
      <div
        data-iq-picker-stage
        class="relative flex min-h-[420px] flex-[1_1_360px] items-center justify-center"
      >
        <div class="absolute top-3 left-3 rounded-full bg-white/10 px-2.5 py-1 font-mono text-xs font-semibold text-white">
          {t('qAssistant.customize')}
        </div>
        <IQMascot
          mascot={props.mascot}
          class="h-[400px] w-[320px] max-w-full"
        />
      </div>
      <div class="flex min-w-0 flex-[1_1_340px] flex-col gap-4 p-6">
        <p class="text-sm text-ink-muted">{t('qAssistant.customizeHint')}</p>
        <Row label={t('qAssistant.character')}>
          <For each={CHARACTERS}>
            {([key, label]) => (
              <Chip
                on={props.mascot.character === key}
                onClick={() => props.onChange({ character: key })}
              >
                {label}
              </Chip>
            )}
          </For>
        </Row>
        <Row label={t('qAssistant.form')}>
          <For each={FORMS}>
            {([key, label]) => (
              <Chip
                on={props.mascot.form === key}
                onClick={() => props.onChange({ form: key })}
              >
                {label}
              </Chip>
            )}
          </For>
        </Row>
        <Row label={t('qAssistant.gear')}>
          <For each={GEAR}>
            {([key, label]) => (
              <Chip
                on={props.mascot.gear.includes(key)}
                onClick={() => toggleGear(key)}
              >
                {label}
              </Chip>
            )}
          </For>
        </Row>
        <Row label={t('qAssistant.animal')}>
          <For each={ANIMALS}>
            {([key, label]) => (
              <Chip
                on={props.mascot.animal === key}
                onClick={() => props.onChange({ animal: key })}
              >
                {label}
              </Chip>
            )}
          </For>
        </Row>
        <div class="text-[11px] font-semibold uppercase tracking-[.14em] text-ink-muted">
          {t('qAssistant.face')}
        </div>
        <div class="grid max-h-[220px] grid-cols-[repeat(auto-fill,minmax(52px,1fr))] gap-1.5 overflow-auto p-0.5">
          <For each={FACE_NAMES}>
            {(name, index) => (
              <button
                type="button"
                title={name}
                aria-label={name}
                aria-pressed={props.mascot.face === index()}
                data-iq-face-tile
                onClick={() => props.onChange({ face: index() })}
                class={cn(
                  'flex h-[52px] cursor-pointer items-center justify-center rounded-xl border-2 p-0 active:scale-[.92]',
                  props.mascot.face === index()
                    ? 'border-(--quewd-brand-cyan)'
                    : 'border-transparent'
                )}
              >
                <IQMascotFace
                  mascot={props.mascot}
                  face={index()}
                  class="h-[41px] w-11"
                />
              </button>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}
