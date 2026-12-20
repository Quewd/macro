import { t } from '@app/lib/i18n';
import ProhibitIcon from '@phosphor/prohibit.svg';
import { Button, cn } from '@ui';
import { CloseIcon as XIcon } from '@ui/icons';
import { For, type JSX } from 'solid-js';
import { IQMascot, IQMascotFace } from './IQMascot';
import {
  ANIMALS,
  asCharacter,
  CHARACTERS,
  FACE_NAMES,
  FACE_ORDER,
  FORM_FRAMES,
  FORMS,
  GEAR,
  type Mascot,
  type MascotGear,
  WORN_HEAD_FRAME,
} from './mascot';

/** One choice: its picture over its name. A white ring marks a chosen one. */
function Tile(props: {
  label: string;
  on: boolean;
  onClick: () => void;
  children: JSX.Element;
}) {
  return (
    <button
      type="button"
      aria-pressed={props.on}
      data-iq-tile
      onClick={() => props.onClick()}
      class={cn(
        'flex min-w-0 flex-col items-center gap-1 rounded-2xl bg-ink/5 px-0.5 py-2 outline-none hover:bg-ink/10 focus-visible:ring-2 focus-visible:ring-accent',
        props.on && 'ring-2 ring-ink'
      )}
    >
      <span class="flex aspect-square w-full items-center justify-center overflow-hidden">
        {props.children}
      </span>
      <span class="w-full text-balance text-center text-[11px] font-medium leading-tight tracking-tight text-ink">
        {props.label}
      </span>
    </button>
  );
}

/** One step of the look: its name and its choices. */
function Step(props: { title: string; wide?: boolean; children: JSX.Element }) {
  return (
    <section class="flex flex-col gap-2.5" aria-label={props.title}>
      <h3 class="text-sm font-semibold text-ink">{props.title}</h3>
      <div
        class={cn(
          'grid',
          props.wide
            ? 'grid-cols-4 gap-2.5'
            : 'grid-cols-4 gap-1.5 @sm:grid-cols-6'
        )}
      >
        {props.children}
      </div>
    </section>
  );
}

/**
 * iQ's panel: iQ big on top, then one short page, top to bottom: pick your
 * guy, his body, accessories, face. Every tap dresses iQ at once, so there is
 * nothing to save and no second screen.
 */
export function IQMascotPicker(props: {
  mascot: Mascot;
  onChange: (mascot: Mascot) => void;
  onClose: () => void;
}) {
  const change = (next: Partial<Mascot>) =>
    props.onChange({ ...props.mascot, ...next });
  const toggleGear = (gear: MascotGear) =>
    change({
      gear: props.mascot.gear.includes(gear)
        ? props.mascot.gear.filter((worn) => worn !== gear)
        : [...props.mascot.gear, gear],
    });
  /** The head alone, wearing only what the tile offers. */
  const wearing = (worn: Partial<Mascot>): Mascot => ({
    ...props.mascot,
    form: 'head',
    gear: [],
    animal: 'none',
    ...worn,
  });
  return (
    <div
      data-iq-picker
      class="@container flex max-h-[min(820px,calc(100dvh-32px))] flex-col"
    >
      <div class="relative flex shrink-0 justify-center px-5 pb-3 pt-6">
        <IQMascot
          mascot={props.mascot}
          alive
          noFloor
          viewBox={
            props.mascot.form === 'head'
              ? WORN_HEAD_FRAME
              : FORM_FRAMES[props.mascot.form]
          }
          class="h-48 w-auto"
        />
        <div class="absolute right-4 top-4">
          <Button
            variant="ghost"
            size="icon-md"
            aria-label={t('qAssistant.close')}
            onClick={() => props.onClose()}
          >
            <XIcon class="size-5" />
          </Button>
        </div>
      </div>
      <div class="flex min-h-0 flex-col gap-6 overflow-y-auto px-5 pb-6 pt-1">
        <Step title={t('qAssistant.pickGuy')} wide>
          <For each={CHARACTERS}>
            {([character, label]) => (
              <Tile
                label={label}
                on={props.mascot.character === character}
                onClick={() =>
                  props.onChange(asCharacter(props.mascot, character))
                }
              >
                <IQMascotFace
                  mascot={asCharacter(props.mascot, character)}
                  face={asCharacter(props.mascot, character).face}
                  class="size-full"
                />
              </Tile>
            )}
          </For>
        </Step>
        <Step title={t('qAssistant.pickBody')} wide>
          <For each={FORMS}>
            {([form, label]) => (
              <Tile
                label={label}
                on={props.mascot.form === form}
                onClick={() => change({ form })}
              >
                <IQMascot
                  mascot={{ ...wearing({}), form }}
                  paused
                  noFloor
                  viewBox={FORM_FRAMES[form]}
                  class="size-full"
                />
              </Tile>
            )}
          </For>
        </Step>
        <Step title={t('qAssistant.accessories')}>
          <Tile
            label={t('qAssistant.wearNothing')}
            on={
              props.mascot.gear.length === 0 && props.mascot.animal === 'none'
            }
            onClick={() => change({ gear: [], animal: 'none' })}
          >
            <ProhibitIcon class="size-8 text-ink-muted" />
          </Tile>
          <For each={GEAR}>
            {([gear, label]) => (
              <Tile
                label={label}
                on={props.mascot.gear.includes(gear)}
                onClick={() => toggleGear(gear)}
              >
                <IQMascot
                  mascot={wearing({ gear: [gear] })}
                  paused
                  noFloor
                  viewBox={WORN_HEAD_FRAME}
                  class="size-full"
                />
              </Tile>
            )}
          </For>
          <For each={ANIMALS.filter(([animal]) => animal !== 'none')}>
            {([animal, label]) => (
              <Tile
                label={label}
                on={props.mascot.animal === animal}
                onClick={() =>
                  change({
                    animal: props.mascot.animal === animal ? 'none' : animal,
                  })
                }
              >
                <IQMascot
                  mascot={wearing({ animal })}
                  paused
                  noFloor
                  viewBox={WORN_HEAD_FRAME}
                  class="size-full"
                />
              </Tile>
            )}
          </For>
        </Step>
        <Step title={t('qAssistant.face')}>
          <For each={FACE_ORDER}>
            {(face) => (
              <Tile
                label={FACE_NAMES[face]}
                on={props.mascot.face === face}
                onClick={() => change({ face })}
              >
                <IQMascotFace
                  mascot={props.mascot}
                  face={face}
                  class="size-full"
                />
              </Tile>
            )}
          </For>
        </Step>
      </div>
    </div>
  );
}
