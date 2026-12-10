import { t } from '@app/lib/i18n';
import { makePersistedState } from '@app/lib/persistence';
import { TOKENS } from '@core/hotkey/tokens';
import { hasOverlayTitleBar } from '@core/util/platform';
import { Button, cn } from '@ui';
import {
  createRoot,
  createSignal,
  type JSX,
  type ParentProps,
  Show,
} from 'solid-js';
import { z } from 'zod';
import { QuewdRightPanelIcon } from './sidebar-next/quewd-icons';

const OPEN_KEY = 'quewd:right-panel:open';
const WIDTH_KEY = 'quewd:right-panel:width';
const MIN_WIDTH = 320;
const MAX_WIDTH = 640;
const DEFAULT_WIDTH = 420;

const OPEN_VALUE = z.enum(['true', 'false']);
const WIDTH_VALUE = z.coerce.number().min(MIN_WIDTH).max(MAX_WIDTH);

/**
 * The window's third panel, docked at its right edge for the full height (no
 * title bar above it). Whether it is open and how wide it is are remembered on
 * this device. Its header row and content are mounted by the panel's owner
 * through `RightPanel`'s children.
 */
const state = createRoot(() => {
  const [open, setOpen] = makePersistedState(createSignal(false), {
    storages: {
      restore: () => {
        const parsed = OPEN_VALUE.safeParse(localStorage.getItem(OPEN_KEY));
        return parsed.success ? parsed.data === 'true' : undefined;
      },
      write: (value) => localStorage.setItem(OPEN_KEY, String(value)),
    },
  });
  const [width, setWidth] = makePersistedState(createSignal(DEFAULT_WIDTH), {
    storages: {
      restore: () => {
        const parsed = WIDTH_VALUE.safeParse(localStorage.getItem(WIDTH_KEY));
        return parsed.success ? parsed.data : undefined;
      },
      write: (value) => localStorage.setItem(WIDTH_KEY, String(value)),
    },
  });
  return { open, setOpen, width, setWidth };
});

export const rightPanel = {
  isOpen: state.open,
  open: () => state.setOpen(true),
  close: () => state.setOpen(false),
  toggle: () => state.setOpen(!state.open()),
};

/** Opens and closes the third panel; sits at the far top-right of a page. */
export function RightPanelToggle(props: { class?: string }) {
  const label = () =>
    rightPanel.isOpen() ? t('nav.hideRightPanel') : t('nav.showRightPanel');
  return (
    <Button
      aria-label={label()}
      aria-expanded={rightPanel.isOpen()}
      tooltip={{ content: label(), hotkey: TOKENS.global.toggleSidebar }}
      variant="ghost"
      size="icon-sm"
      class={cn('shrink-0', props.class)}
      data-right-panel-toggle=""
      onClick={() => rightPanel.toggle()}
    >
      <QuewdRightPanelIcon class="size-[18px]" />
    </Button>
  );
}

/**
 * The docked panel. `header` is its top row, level with the window buttons;
 * the panel's own toggle closes it from the row's right end. A `bare` panel
 * has no row of its own: its content draws its own top row and toggle.
 */
export function RightPanel(
  props: ParentProps<{ header?: JSX.Element; bare?: boolean }>
) {
  const startResize = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = state.width();
    const move = (next: PointerEvent) =>
      state.setWidth(
        Math.min(
          MAX_WIDTH,
          Math.max(MIN_WIDTH, startWidth + startX - next.clientX)
        )
      );
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };

  return (
    <Show when={rightPanel.isOpen()}>
      <aside
        aria-label={t('nav.rightPanelLabel')}
        class="relative flex h-full min-h-0 shrink-0 flex-col border-l border-edge-frame bg-panel"
        style={{ width: `${state.width()}px` }}
        data-right-panel=""
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t('nav.resizeRightPanel')}
          class="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize"
          onPointerDown={startResize}
        />
        <Show when={!props.bare}>
          <div
            data-tauri-drag-region
            data-right-panel-header=""
            class={cn(
              'flex h-12 shrink-0 items-center gap-1 pr-2 pl-2',
              // On the macOS title row with the traffic lights.
              hasOverlayTitleBar() && 'h-11'
            )}
          >
            <div
              data-tauri-drag-region
              class="flex h-full min-w-0 flex-1 items-center"
            >
              {props.header}
            </div>
            <RightPanelToggle />
          </div>
        </Show>
        <div
          class={cn(
            'min-h-0 flex-1',
            props.bare ? 'flex flex-col overflow-hidden' : 'overflow-auto'
          )}
          data-right-panel-body=""
        >
          {props.children}
        </div>
      </aside>
    </Show>
  );
}
