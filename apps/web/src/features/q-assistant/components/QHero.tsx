import { t } from '@app/lib/i18n';
import {
  QuewdSwirlIcon,
  QuewdWordmark,
} from '@components/app/sidebar-next/quewd-icons';
import { ContextMenuContent, MenuItem } from '@core/component/ContextMenu';
import ArrowSquareOutIcon from '@icon/system/regular/arrow-square-out.svg';
import DotsThreeIcon from '@icon/system/regular/dots-three.svg';
import GearSixIcon from '@icon/system/regular/gear-six.svg';
import PauseIcon from '@icon/system/regular/pause.svg';
import PulseIcon from '@icon/system/regular/pulse.svg';
import { DropdownMenu } from '@kobalte/core/dropdown-menu';
import { cn } from '@ui';
import type { JSX } from 'solid-js';

function QAction(
  props: {
    label: string;
    children: JSX.Element;
  } & JSX.ButtonHTMLAttributes<HTMLButtonElement>
) {
  return (
    <button
      type="button"
      data-q-action=""
      aria-label={props.label}
      // Round raised-plate button: the sidebar's plate at icon size.
      class="row-plate flex size-8 items-center justify-center rounded-[var(--radius-control,10px)] text-ink-muted outline-none transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-accent data-[expanded]:text-ink aria-pressed:text-accent touch:size-9"
      onClick={props.onClick}
      aria-pressed={props['aria-pressed']}
    >
      {props.children}
    </button>
  );
}

/**
 * The top of quewd's own thread: a soft brand-blue wash, the swirl turning slowly
 * in its centre (still under reduced motion) over the white wordmark, and its
 * actions top right.
 * Every action is wired to something the app already does; see the props.
 */
export function QHero(props: {
  /** The session's side panel: summary, plan and changed files. */
  activityOpen: boolean;
  onToggleActivity: () => void;
  /** Settings > Agents: name, instructions, model, where it runs. */
  onOpenSettings: () => void;
  /** quewd's thread on its own, in a new window or tab. */
  onOpenInNewWindow: () => void;
  /** Stops the turn in flight; off when Q is idle. */
  canPause: boolean;
  onPause: () => void;
}) {
  return (
    <section
      data-q-hero=""
      class="relative flex w-full shrink-0 flex-col items-center pt-8 pb-2 touch:pt-[calc(var(--mobile-content-inset-top,0px)+1.25rem)]"
    >
      <div
        aria-hidden="true"
        class="pointer-events-none absolute inset-x-0 top-0 h-56 bg-[radial-gradient(80%_100%_at_50%_0%,rgb(25_194_255/0.22)_0%,rgb(8_157_239/0.10)_45%,transparent_100%)]"
      />
      <div
        data-q-actions=""
        class="absolute top-3 right-4 z-1 flex items-center gap-2 touch:right-(--mobile-chrome-gutter) touch:top-[calc(var(--mobile-content-inset-top,0px)+0.5rem)]"
      >
        <QAction
          label={t('qAssistant.activity')}
          aria-pressed={props.activityOpen}
          onClick={() => props.onToggleActivity()}
        >
          <PulseIcon class="size-4" />
        </QAction>
        <QAction
          label={t('qAssistant.settings')}
          onClick={() => props.onOpenSettings()}
        >
          <GearSixIcon class="size-4" />
        </QAction>
        <DropdownMenu placement="bottom-end" gutter={8}>
          <DropdownMenu.Trigger
            data-q-action=""
            aria-label={t('qAssistant.moreActions')}
            class="row-plate flex size-8 items-center justify-center rounded-[var(--radius-control,10px)] text-ink-muted outline-none transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-accent data-[expanded]:text-ink aria-pressed:text-accent touch:size-9"
          >
            <DotsThreeIcon class="size-4" />
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <ContextMenuContent
              contentComponent={DropdownMenu.Content}
              class="min-w-48"
            >
              <MenuItem
                text={t('qAssistant.openInNewWindow')}
                icon={ArrowSquareOutIcon}
                onClick={() => props.onOpenInNewWindow()}
              />
              <MenuItem
                text={t('qAssistant.pause')}
                icon={PauseIcon}
                disabled={!props.canPause}
                onClick={() => props.onPause()}
              />
            </ContextMenuContent>
          </DropdownMenu.Portal>
        </DropdownMenu>
      </div>
      <div
        data-q-swirl=""
        class="relative flex size-20 items-center justify-center rounded-full touch:size-16"
      >
        <div
          aria-hidden="true"
          class="absolute inset-2 rounded-full bg-(--quewd-brand-cyan)/15 blur-xl"
        />
        <QuewdSwirlIcon
          data-q-swirl-spin=""
          class={cn(
            'relative size-14 text-(--quewd-brand-cyan) touch:size-11',
            'animate-[spin_14s_linear_infinite] motion-reduce:animate-none'
          )}
        />
      </div>
      <QuewdWordmark class="relative mt-3 text-[28px] touch:text-2xl" />
    </section>
  );
}
