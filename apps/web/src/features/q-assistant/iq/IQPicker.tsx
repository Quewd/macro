import { t } from '@app/lib/i18n';
import { Button, cn } from '@ui';
import { CloseIcon as XIcon } from '@ui/icons';
import { For, type JSX } from 'solid-js';
import { IQCharacter } from './IQCharacter';
import {
  IQ_CHARACTERS,
  IQ_STYLES,
  type IQLook,
  withCharacter,
  withStyle,
} from './look';

/** One choice: its picture over its name. A ring marks the chosen one. */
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
        // No tinted box: each character stands on the panel as it does on the page.
        'flex min-w-0 flex-col items-center gap-1.5 rounded-2xl p-2 outline-none hover:ring-1 hover:ring-ink/20 focus-visible:ring-2 focus-visible:ring-accent',
        props.on && 'ring-2 ring-accent'
      )}
    >
      <span class="flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl">
        {props.children}
      </span>
      <span class="w-full text-balance text-center text-xs font-medium leading-tight text-ink">
        {props.label}
      </span>
    </button>
  );
}

/** One step: its name and its choices. */
function Step(props: { title: string; cols: 2 | 4; children: JSX.Element }) {
  return (
    <section class="flex flex-col gap-2.5" aria-label={props.title}>
      <h3 class="text-sm font-semibold text-ink">{props.title}</h3>
      <div
        class={cn(
          'grid gap-2.5',
          props.cols === 2 ? 'grid-cols-2' : 'grid-cols-4'
        )}
      >
        {props.children}
      </div>
    </section>
  );
}

/**
 * iQ's panel: iQ big on top, then two steps: pick a character, then one of
 * its four styles. Every tap changes iQ at once; there is nothing to save.
 */
export function IQPicker(props: {
  look: IQLook;
  onChange: (look: IQLook) => void;
  onClose: () => void;
}) {
  const styles = () => IQ_STYLES[props.look.character];
  return (
    <div
      data-iq-picker
      class="flex max-h-[min(720px,calc(100dvh-32px))] flex-col"
    >
      <div class="relative flex shrink-0 justify-center px-5 pb-2 pt-6">
        <IQCharacter kind={props.look.style} class="size-40" />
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
        <Step title={t('qAssistant.pickCharacter')} cols={2}>
          <For each={IQ_CHARACTERS}>
            {(character) => (
              <Tile
                label={t(character.name)}
                on={props.look.character === character.id}
                onClick={() =>
                  props.onChange(withCharacter(props.look, character.id))
                }
              >
                <IQCharacter
                  kind={withCharacter(props.look, character.id).style}
                  still
                  class="size-full"
                />
              </Tile>
            )}
          </For>
        </Step>
        <Step title={t('qAssistant.pickStyle')} cols={4}>
          <For each={styles()}>
            {(style) => (
              <Tile
                label={t(style.name)}
                on={props.look.style === style.kind}
                onClick={() =>
                  props.onChange(withStyle(props.look, style.kind))
                }
              >
                <IQCharacter kind={style.kind} still class="size-full" />
              </Tile>
            )}
          </For>
        </Step>
      </div>
    </div>
  );
}
