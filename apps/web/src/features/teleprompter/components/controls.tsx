import CaretRightIcon from '@icon/system/regular/caret-right.svg';
import { cn } from '@ui/utils/classname';
import { For, type JSX, Show } from 'solid-js';

/**
 * The teleprompter's own dark controls: it is a studio tool and stays dark in
 * either app theme. Its colors are set once, on the page.
 */
export const PALETTE = {
  '--tp-bg': '#0f0f11',
  '--tp-panel': '#1c1c1f',
  '--tp-raised': '#29292d',
  '--tp-field': '#0b0b0d',
  '--tp-line': '#38383e',
  '--tp-ink': '#f4f5f7',
  '--tp-muted': '#a0a3ad',
  '--tp-blue': 'var(--quewd-brand-azure)',
  'color-scheme': 'dark',
} as const;

const FOCUS =
  'outline-none focus-visible:ring-2 focus-visible:ring-(--tp-blue)';
const FIELD = cn(
  'h-8 not-touch:h-7 w-full min-w-0 appearance-none rounded-md border border-(--tp-line) bg-(--tp-field) pr-6 pl-2 text-(--tp-ink) text-[13px]',
  FOCUS
);
/** A thin track with an upright handle, as studio software draws it. */
export const SLIDER = cn(
  'h-5 min-w-0 cursor-pointer appearance-none bg-transparent',
  '[&::-webkit-slider-runnable-track]:h-0.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-(--tp-muted)/50',
  '[&::-webkit-slider-thumb]:-mt-[7px] [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-1.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-sm [&::-webkit-slider-thumb]:bg-(--tp-ink)',
  FOCUS
);

export function Section(props: { title: string; children: JSX.Element }) {
  return (
    <details
      open
      class="group rounded-lg border border-(--tp-line) bg-(--tp-panel)"
    >
      <summary
        class={cn(
          'flex h-10 not-touch:h-8 cursor-pointer select-none list-none items-center gap-2 px-3 font-semibold text-(--tp-ink) text-[13px]',
          FOCUS
        )}
      >
        <CaretRightIcon class="size-3 transition-transform group-open:rotate-90" />
        {props.title}
      </summary>
      <div class="flex flex-col gap-2.5 not-touch:gap-1 border-(--tp-line) border-t px-3 py-3 not-touch:py-2">
        {props.children}
      </div>
    </details>
  );
}

export function Row(props: { label: string; children: JSX.Element }) {
  return (
    <div class="grid min-h-8 not-touch:min-h-7 grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2">
      <span class="text-(--tp-muted) text-xs leading-tight">{props.label}</span>
      <div class="flex min-w-0 items-center gap-2">{props.children}</div>
    </div>
  );
}

export function SliderRow(props: {
  label: string;
  /** What it is called where the label alone would say too little. */
  name?: string;
  value: number;
  range: { min: number; max: number; step: number };
  unit: string;
  onChange: (value: number) => void;
}) {
  const set = (value: number) => {
    if (!Number.isFinite(value)) return;
    props.onChange(Math.min(props.range.max, Math.max(props.range.min, value)));
  };
  return (
    <Row label={props.label}>
      <input
        type="range"
        aria-label={props.name ?? props.label}
        min={props.range.min}
        max={props.range.max}
        step={props.range.step}
        value={props.value}
        onInput={(event) => set(event.currentTarget.valueAsNumber)}
        class={cn(SLIDER, 'flex-1')}
      />
      <span class="flex w-[4.5rem] shrink-0 items-center rounded-md border border-(--tp-line) bg-(--tp-field) pr-1">
        <input
          type="number"
          aria-label={props.name ?? props.label}
          min={props.range.min}
          max={props.range.max}
          step={props.range.step}
          value={props.value}
          onChange={(event) => {
            set(event.currentTarget.valueAsNumber);
            // The number is in: the next pedal press is for the prompter.
            event.currentTarget.blur();
          }}
          class={cn(
            'h-8 not-touch:h-6 w-full min-w-0 rounded-md bg-transparent pl-2 text-(--tp-ink) text-[13px] tabular-nums',
            FOCUS
          )}
        />
        <span class="text-(--tp-muted) text-xs">{props.unit}</span>
      </span>
    </Row>
  );
}

export function Toggle(props: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  testId?: string;
}) {
  return (
    <Row label={props.label}>
      <button
        type="button"
        role="switch"
        aria-checked={props.checked}
        aria-label={props.label}
        disabled={props.disabled}
        data-testid={props.testId}
        onClick={() => props.onChange(!props.checked)}
        class={cn(
          'relative h-6 w-10 shrink-0 rounded-full transition-colors disabled:opacity-40',
          props.checked ? 'bg-(--tp-blue)' : 'bg-(--tp-raised)',
          FOCUS
        )}
      >
        <span
          class={cn(
            'absolute top-0.5 left-0.5 size-5 rounded-full bg-[white] transition-transform',
            props.checked && 'translate-x-4'
          )}
        />
      </button>
    </Row>
  );
}

export function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: { id: T; name: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={props.label}
      class="flex rounded-md border border-(--tp-line) bg-(--tp-field) p-0.5"
    >
      <For each={props.options}>
        {(option) => (
          <button
            type="button"
            aria-pressed={props.value === option.id}
            onClick={() => props.onChange(option.id)}
            class={cn(
              'h-7 whitespace-nowrap rounded px-1.5 font-medium text-xs',
              props.value === option.id
                ? 'bg-(--tp-blue) text-[white]'
                : 'text-(--tp-muted)',
              FOCUS
            )}
          >
            {option.name}
          </button>
        )}
      </For>
    </div>
  );
}

export function Select(props: {
  label: string;
  value: string | undefined;
  options: { id: string; name: string }[];
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return (
    <span class="relative flex w-full min-w-0">
      <select
        aria-label={props.label}
        class={FIELD}
        onChange={(event) => props.onChange(event.currentTarget.value)}
      >
        <Show when={props.placeholder && !props.value}>
          <option value="" selected disabled>
            {props.placeholder}
          </option>
        </Show>
        <For each={props.options}>
          {(option) => (
            <option value={option.id} selected={option.id === props.value}>
              {option.name}
            </option>
          )}
        </For>
      </select>
      <CaretRightIcon class="pointer-events-none absolute top-1/2 right-2 size-3 -translate-y-1/2 rotate-90 text-(--tp-muted)" />
    </span>
  );
}

export function Swatch(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Row label={props.label}>
      <input
        type="color"
        aria-label={props.label}
        value={props.value}
        onInput={(event) => props.onChange(event.currentTarget.value)}
        class={cn(
          'size-8 not-touch:size-6 cursor-pointer appearance-none border-0 bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-sm [&::-webkit-color-swatch]:border-(--tp-line)',
          FOCUS
        )}
      />
    </Row>
  );
}

export function ToolButton(props: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  testId?: string;
  class?: string;
  children: JSX.Element;
}) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.active}
      disabled={props.disabled}
      data-testid={props.testId}
      onClick={props.onClick}
      class={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-md text-(--tp-ink) not-touch:hover:bg-(--tp-raised) disabled:opacity-35',
        props.active && 'bg-(--tp-blue) not-touch:hover:bg-(--tp-blue)',
        FOCUS,
        props.class
      )}
    >
      {props.children}
    </button>
  );
}
