import { cn } from '@ui';
import { type JSX, onMount, Show } from 'solid-js';
import './iq-mascot.css';
import { fireAndForget } from '@core/util/fireAndForget';
import { type Mascot, mascotRefs } from './mascot';

let defsAdded: Promise<void> | undefined;

/** Eric's parts, put in the page once; every `IQMascot` draws from them. */
export function addMascotParts(): Promise<void> {
  defsAdded ??= import('./iq-mascot-defs.svg?raw').then(({ default: svg }) => {
    if (document.querySelector('[data-iq-mascot-parts]')) return;
    const host = document.createElement('div');
    host.setAttribute('data-iq-mascot-parts', '');
    host.setAttribute('aria-hidden', 'true');
    host.innerHTML = svg;
    document.body.append(host);
  });
  return defsAdded;
}

const motion = (origin: string, name: string, seconds: number, delay = 0) =>
  ({
    'transform-box': 'view-box',
    'transform-origin': origin,
    animation: `${name} ${seconds}s ease-in-out ${delay}s infinite`,
  }) as JSX.CSSProperties;

/** The head and everything worn on it, as the file stacks them. */
function Head(props: { mascot: Mascot; face: number; alive?: boolean }) {
  const refs = () => mascotRefs(props.mascot, props.face);
  const has = (gear: Mascot['gear'][number]) =>
    props.mascot.gear.includes(gear);
  return (
    <>
      <use href={refs().animalBack} />
      <Show when={has('hoodie')}>
        <use href={refs().hood} />
      </Show>
      {/* Over the hood: behind it, only the jets' flames would show. */}
      <Show when={has('jet') && props.mascot.form !== 'full'}>
        <use href="#acc_jetHead" />
      </Show>
      <use href={refs().head} />
      <use href={refs().animalFront} />
      <g data-iq-blink={props.alive ? '' : undefined}>
        <use
          href={refs().face}
          data-iq-face={props.face}
          transform="translate(45.24 5.43) scale(1.095)"
        />
      </g>
      <Show when={has('phones')}>
        <use href="#acc_phones" />
      </Show>
      <Show when={has('cap')}>
        <use href="#acc_cap" />
      </Show>
      <Show when={has('shades')}>
        <use href="#acc_shades" />
      </Show>
    </>
  );
}

/** One limb: outline, body and sheen, Eric's three strokes. */
function Limb(props: { d: string }) {
  return (
    <>
      <path
        d={props.d}
        fill="none"
        data-iq-limb="outline"
        stroke-width="10"
        stroke-linecap="round"
      />
      <path
        d={props.d}
        fill="none"
        data-iq-limb="body"
        stroke-width="5"
        stroke-linecap="round"
      />
      <path
        d={props.d}
        fill="none"
        data-iq-limb="sheen"
        stroke-width="1.4"
        stroke-linecap="round"
        transform="translate(-1.3 -1)"
      />
    </>
  );
}

/**
 * iQ, put together from Eric's parts exactly as his Customize panel does:
 * the chosen character, form, gear and animal, wearing `face` (the chosen
 * face when not given). `paused` holds every motion still.
 */
export function IQMascot(props: {
  mascot: Mascot;
  face?: number;
  paused?: boolean;
  class?: string;
  /** The file's preview frame; a tighter one crops to the head. */
  viewBox?: string;
  /** Always living: blinks and looks around between reactions. */
  alive?: boolean;
  /** Leave out the glow on the floor, which falls outside a tight frame. */
  noFloor?: boolean;
}) {
  onMount(() => fireAndForget(addMascotParts(), 'IQMascot'));
  const face = () => props.face ?? props.mascot.face;
  const refs = () => mascotRefs(props.mascot, face());
  const form = () => props.mascot.form;
  return (
    <svg
      viewBox={props.viewBox ?? '-20 -60 240 300'}
      class={cn('overflow-visible', props.class)}
      data-iq-mascot={props.mascot.character}
      data-iq-form={form()}
      data-paused={props.paused ? 'true' : 'false'}
      aria-hidden="true"
    >
      <Show when={!props.noFloor}>
        <ellipse
          cx="100"
          cy="228"
          rx="50"
          ry="6"
          fill="var(--quewd-brand-cyan)"
          opacity=".24"
        />
      </Show>
      <Show when={form() === 'head'}>
        <g style={motion('100px 160px', 'eHover', 2.4)}>
          <g transform="translate(0 110)">
            <g data-iq-look={props.alive ? '' : undefined}>
              <Head mascot={props.mascot} face={face()} alive={props.alive} />
            </g>
          </g>
        </g>
      </Show>
      <Show when={form() === 'tuck'}>
        <use href={refs().shoe} transform="translate(82 214) scale(-1 1)" />
        <use href={refs().shoe} transform="translate(120 214)" />
        <g transform="translate(0 110)">
          <g data-iq-look={props.alive ? '' : undefined}>
            <Head mascot={props.mascot} face={face()} alive={props.alive} />
          </g>
        </g>
        <use href="#g14fist" transform="translate(48 172) rotate(160)" />
        <use href="#g14thumb" transform="translate(152 170) rotate(-8)" />
      </Show>
      <Show when={form() === 'float'}>
        <g style={motion('100px 100px', 'fBob', 2.4)}>
          <g transform="translate(0 34)">
            <g data-iq-look={props.alive ? '' : undefined}>
              <Head mascot={props.mascot} face={face()} alive={props.alive} />
            </g>
          </g>
        </g>
        <g style={motion('30px 130px', 'fBob', 2.4, -0.6)}>
          <g transform="translate(28 132) scale(.85)">
            <g style={motion('0px 20px', 'hWave', 1.2)}>
              <use href="#hd2" />
            </g>
          </g>
        </g>
        <g style={motion('172px 130px', 'fBob', 2.4, -1.2)}>
          <use href="#hd0" transform="translate(172 136) scale(.85)" />
        </g>
        <g style={motion('84px 206px', 'fBob', 2.4, -0.3)}>
          <use href={refs().shoe} transform="translate(84 206) scale(-1 1)" />
        </g>
        <g style={motion('118px 206px', 'fBob', 2.4, -0.9)}>
          <use href={refs().shoe} transform="translate(118 206)" />
        </g>
      </Show>
      <Show when={form() === 'full'}>
        <g style={motion('100px 226px', 'sSway', 3)}>
          <Show
            when={
              props.mascot.gear.includes('jet') &&
              !props.mascot.gear.includes('hoodie')
            }
          >
            <use href="#acc_jetBody" />
          </Show>
          <Limb d="M92 138Q88 176 84 210" />
          <Limb d="M108 138Q114 176 118 210" />
          <use href={refs().shoe} transform="translate(82 214) scale(-1 1)" />
          <use href={refs().shoe} transform="translate(120 214)" />
          <use href={refs().torso} />
          <Show when={props.mascot.gear.includes('hoodie')}>
            <use href={refs().hoodieBody} />
            {/* Worn over the hoodie, which would hide the tanks. */}
            <Show when={props.mascot.gear.includes('jet')}>
              <use href="#acc_jetBody" />
            </Show>
          </Show>
          <Limb d="M85 104Q62 112 70 132" />
          <use href="#g14fist" transform="translate(70 132) rotate(160)" />
          <g style={motion('116px 102px', 'sThumb', 3)}>
            <Limb d="M115 104Q146 106 152 80" />
            <use href="#g14thumb" transform="translate(152 80) rotate(-8)" />
          </g>
          <g style={motion('100px 94px', 'mTilt', 2.6)}>
            <g data-iq-look={props.alive ? '' : undefined}>
              <Head mascot={props.mascot} face={face()} alive={props.alive} />
            </g>
          </g>
        </g>
      </Show>
    </svg>
  );
}

/** Just the head wearing `face`, framed as the file's face grid frames it. */
export function IQMascotFace(props: {
  mascot: Mascot;
  face: number;
  class?: string;
}) {
  onMount(() => fireAndForget(addMascotParts(), 'IQMascot'));
  const refs = () => mascotRefs(props.mascot, props.face);
  return (
    <svg viewBox="44 -6 112 104" class={props.class} aria-hidden="true">
      <use href={refs().head} />
      <use href={refs().face} transform="translate(45.24 5.43) scale(1.095)" />
    </svg>
  );
}
