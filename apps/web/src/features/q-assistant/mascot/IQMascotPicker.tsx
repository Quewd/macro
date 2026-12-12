import { t } from '@app/lib/i18n';
import { type PillTabItem, PillTabs } from '@components/app/mobile/PillTabs';
import XIcon from '@icon/system/regular/x.svg';
import ArrowLeftIcon from '@phosphor/arrow-left.svg';
import PencilIcon from '@phosphor/pencil-simple.svg';
import PlusIcon from '@phosphor/plus.svg';
import { Button, cn } from '@ui';
import { createSignal, For, type JSX, Match, Show, Switch } from 'solid-js';
import { IQMascot, IQMascotFace } from './IQMascot';
import {
  ANIMALS,
  BODY_LOOKS,
  CHARACTERS,
  DEFAULT_MASCOT,
  FACE_NAMES,
  FORM_FRAMES,
  FORMS,
  GEAR,
  HEAD_LOOKS,
  type Mascot,
  type MascotGear,
  sameMascot,
} from './mascot';

type Part = 'body' | 'face' | 'gear' | 'animal';

const partTabs = (): PillTabItem<Part>[] => [
  { value: 'body', label: t('qAssistant.partBody') },
  { value: 'face', label: t('qAssistant.face') },
  { value: 'gear', label: t('qAssistant.accessories') },
  { value: 'animal', label: t('qAssistant.animal') },
];

const lookName = (mascot: Mascot) =>
  [
    CHARACTERS.find(([key]) => key === mascot.character)?.[1],
    FORMS.find(([key]) => key === mascot.form)?.[1],
    ...GEAR.filter(([key]) => mascot.gear.includes(key)).map(
      ([, label]) => label
    ),
    mascot.animal === 'none'
      ? undefined
      : ANIMALS.find(([key]) => key === mascot.animal)?.[1],
  ]
    .filter(Boolean)
    .join(', ');

/** One square of either grid: a white ring marks the chosen one. */
function Tile(props: {
  label: string;
  on?: boolean;
  onClick: () => void;
  children: JSX.Element;
}) {
  return (
    <button
      type="button"
      aria-label={props.label}
      aria-pressed={props.on ?? false}
      data-iq-tile
      onClick={() => props.onClick()}
      class={cn(
        'relative flex aspect-square min-w-0 items-center justify-center rounded-2xl bg-ink/5 p-2 outline-none hover:bg-ink/10 focus-visible:ring-2 focus-visible:ring-accent',
        props.on && 'ring-2 ring-ink'
      )}
    >
      {props.children}
    </button>
  );
}

function Grid(props: { children: JSX.Element }) {
  return (
    <div class="grid grid-cols-4 gap-2.5 p-0.5 @sm:grid-cols-5">
      {props.children}
    </div>
  );
}

/** iQ standing still in a tile, framed to its form. */
function Still(props: { mascot: Mascot }) {
  return (
    <IQMascot
      mascot={props.mascot}
      paused
      noFloor
      viewBox={FORM_FRAMES[props.mascot.form]}
      class="size-full"
    />
  );
}

/**
 * iQ's panel, in the style of ChatGPT's character picker: iQ big on top, then
 * a grid of looks (one tap wears it) with "+" to build a new one and a pencil
 * on the current one. Editing works on a draft: Save wears it, Back drops it.
 */
export function IQMascotPicker(props: {
  mascot: Mascot;
  onChange: (mascot: Mascot) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = createSignal<Mascot | null>(null);
  return (
    <div
      data-iq-picker
      class="@container flex max-h-[min(760px,calc(100dvh-32px))] flex-col p-5"
    >
      <Show
        when={draft()}
        fallback={
          <Looks
            mascot={props.mascot}
            onPick={(mascot) => props.onChange(mascot)}
            onEdit={setDraft}
            onClose={() => props.onClose()}
          />
        }
      >
        {(mascot) => (
          <Editor
            mascot={mascot()}
            onChange={(change) => setDraft({ ...mascot(), ...change })}
            onBack={() => setDraft(null)}
            onSave={() => {
              props.onChange(mascot());
              setDraft(null);
            }}
          />
        )}
      </Show>
    </div>
  );
}

function Looks(props: {
  mascot: Mascot;
  onPick: (mascot: Mascot) => void;
  onEdit: (mascot: Mascot) => void;
  onClose: () => void;
}) {
  // The one iQ wears now leads, so it is never listed twice.
  const others = (looks: readonly Mascot[]) =>
    looks.filter((look) => !sameMascot(look, props.mascot));
  return (
    <>
      <div class="flex justify-end">
        <Button
          variant="ghost"
          size="icon-md"
          aria-label={t('qAssistant.close')}
          onClick={() => props.onClose()}
        >
          <XIcon class="size-5" />
        </Button>
      </div>
      <div class="flex flex-col items-center gap-2 pb-5">
        <IQMascot
          mascot={props.mascot}
          alive
          noFloor
          viewBox={FORM_FRAMES[props.mascot.form]}
          class="h-44 w-auto"
        />
        <span class="text-[32px] font-bold leading-10 text-ink">iQ</span>
      </div>
      <div class="flex min-h-0 flex-col gap-4 overflow-y-auto">
        <Grid>
          <Tile
            label={t('qAssistant.newLook')}
            onClick={() => props.onEdit({ ...DEFAULT_MASCOT, gear: [] })}
          >
            <PlusIcon class="size-7 text-ink-muted" />
          </Tile>
          <Tile
            label={t('qAssistant.editLook')}
            on
            onClick={() => props.onEdit(props.mascot)}
          >
            <Still mascot={props.mascot} />
            <span class="absolute -bottom-1 -right-1 flex size-7 items-center justify-center rounded-full bg-ink text-panel">
              <PencilIcon class="size-4" />
            </span>
          </Tile>
          <For each={others(HEAD_LOOKS)}>
            {(look) => (
              <Tile label={lookName(look)} onClick={() => props.onPick(look)}>
                <Still mascot={look} />
              </Tile>
            )}
          </For>
        </Grid>
        <h3 class="text-sm font-semibold text-ink-muted">
          {t('qAssistant.bodyLooks')}
        </h3>
        <Grid>
          <For each={others(BODY_LOOKS)}>
            {(look) => (
              <Tile label={lookName(look)} onClick={() => props.onPick(look)}>
                <Still mascot={look} />
              </Tile>
            )}
          </For>
        </Grid>
      </div>
    </>
  );
}

function Editor(props: {
  mascot: Mascot;
  onChange: (change: Partial<Mascot>) => void;
  onBack: () => void;
  onSave: () => void;
}) {
  const [part, setPart] = createSignal<Part>('body');
  const headOnly = (change: Partial<Mascot>): Mascot => ({
    ...props.mascot,
    form: 'head',
    ...change,
  });
  const toggleGear = (gear: MascotGear) =>
    props.onChange({
      gear: props.mascot.gear.includes(gear)
        ? props.mascot.gear.filter((worn) => worn !== gear)
        : [...props.mascot.gear, gear],
    });
  return (
    <>
      <div class="flex items-center justify-between">
        <Button
          variant="ghost"
          size="icon-md"
          aria-label={t('qAssistant.back')}
          onClick={() => props.onBack()}
        >
          <ArrowLeftIcon class="size-5" />
        </Button>
        <Button finish="key-white" keySize="sm" onClick={() => props.onSave()}>
          {t('qAssistant.save')}
        </Button>
      </div>
      <div class="flex justify-center pb-4">
        <IQMascot
          mascot={props.mascot}
          alive
          noFloor
          viewBox={FORM_FRAMES[props.mascot.form]}
          class="h-56 w-auto"
        />
      </div>
      <PillTabs
        scrollable
        items={partTabs()}
        value={part()}
        onChange={setPart}
      />
      <div class="mt-4 min-h-0 flex-1 basis-60 overflow-y-auto">
        <Grid>
          <Switch>
            <Match when={part() === 'body'}>
              <For each={FORMS}>
                {([form, label]) => (
                  <Tile
                    label={label}
                    on={props.mascot.form === form}
                    onClick={() => props.onChange({ form })}
                  >
                    <Still mascot={{ ...props.mascot, form }} />
                  </Tile>
                )}
              </For>
            </Match>
            <Match when={part() === 'face'}>
              <For each={FACE_NAMES}>
                {(name, index) => (
                  <Tile
                    label={name}
                    on={props.mascot.face === index()}
                    onClick={() => props.onChange({ face: index() })}
                  >
                    <IQMascotFace
                      mascot={props.mascot}
                      face={index()}
                      class="size-full"
                    />
                  </Tile>
                )}
              </For>
            </Match>
            <Match when={part() === 'gear'}>
              <For each={GEAR}>
                {([gear, label]) => (
                  <Tile
                    label={label}
                    on={props.mascot.gear.includes(gear)}
                    onClick={() => toggleGear(gear)}
                  >
                    {/* A hoodie and a jetpack show on the body. */}
                    <Still
                      mascot={{
                        ...props.mascot,
                        form:
                          gear === 'hoodie' || gear === 'jet' ? 'full' : 'head',
                        gear: [gear],
                      }}
                    />
                  </Tile>
                )}
              </For>
            </Match>
            <Match when={part() === 'animal'}>
              <For each={ANIMALS}>
                {([animal, label]) => (
                  <Tile
                    label={label}
                    on={props.mascot.animal === animal}
                    onClick={() => props.onChange({ animal })}
                  >
                    <Still mascot={headOnly({ animal })} />
                  </Tile>
                )}
              </For>
            </Match>
          </Switch>
        </Grid>
      </div>
      <div class="flex justify-center pt-4">
        <div
          role="group"
          aria-label={t('qAssistant.character')}
          class="flex gap-2 rounded-full bg-ink/5 p-1.5"
        >
          <For each={CHARACTERS}>
            {([character, label]) => (
              <button
                type="button"
                aria-label={label}
                aria-pressed={props.mascot.character === character}
                onClick={() => props.onChange({ character })}
                class={cn(
                  'size-11 rounded-full p-1 outline-none hover:bg-ink/10 focus-visible:ring-2 focus-visible:ring-accent',
                  props.mascot.character === character && 'ring-2 ring-ink'
                )}
              >
                <IQMascotFace
                  mascot={{ ...props.mascot, character }}
                  face={props.mascot.face}
                  class="size-full"
                />
              </button>
            )}
          </For>
        </div>
      </div>
    </>
  );
}
