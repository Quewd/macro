import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import { createElementSize } from '@solid-primitives/resize-observer';
import { Button, type ButtonProps, cn } from '@ui';
import { NewIcon as PlusIcon } from '@ui/icons';
import {
  createSignal,
  type JSX,
  Match,
  onCleanup,
  Show,
  Switch,
  splitProps,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { navigationPanel, useNavigationPanelHost } from './navigation-panel';
import { useInTitleRowExtras } from './title-row-actions';
import { useInNavigationPanel } from './view-shell-context';

/**
 * The navigation's New: a matte black rounded rectangle
 * about half the sidebar wide, left-aligned, with a fat + (Google Drive's
 * "+ New"). Shared by the touch sidebar's New (`SidebarCreateButton`).
 */
export const SIDEBAR_NEW_BUTTON_CLASS =
  'h-10 w-1/2 min-w-28 max-w-full justify-start gap-2 self-start rounded-control px-3.5 text-left text-sm font-medium text-ink';

/**
 * The sidebar New's + : chunky, as Drive's. Our plus at 20px with a 4-unit
 * stroke on its 24 grid (3.33px), round caps, heavier than the label.
 */
export function SidebarNewIcon() {
  return (
    <PlusIcon data-sidebar-new-icon="" class="size-5 shrink-0 stroke-[4]" />
  );
}

/**
 * The New of the window's side panel: the panel's own, or a page's. The matte
 * black pill with a fat + (Google Drive's "+ New"), the same material as the
 * touch sidebar's New (`SidebarCreateButton`), not a plain row.
 */
export function PanelNewRow(
  props: JSX.ButtonHTMLAttributes<HTMLButtonElement>
) {
  return (
    <Button
      {...(props as ButtonProps)}
      variant="secondary"
      size="md"
      class={SIDEBAR_NEW_BUTTON_CLASS}
      data-sidebar-next-item="new"
    >
      <SidebarNewIcon />
      <span class="truncate">{t('nav.newItem')}</span>
    </Button>
  );
}

/** A page's New in the panel, in place of the panel's own. */
function PagePanelNew(props: ButtonProps) {
  onCleanup(navigationPanel.addCreate());
  const [, rest] = splitProps(props, [
    'variant',
    'appearance',
    'finish',
    'keySize',
    'size',
    'loading',
    'fullWidth',
    'tooltip',
    'class',
    'children',
  ]);
  return (
    <Show when={navigationPanel.createSlot()}>
      {(mount) => (
        <Portal
          mount={mount()}
          ref={(element) => {
            element.className = 'contents';
          }}
        >
          <PanelNewRow
            {...(rest as JSX.ButtonHTMLAttributes<HTMLButtonElement>)}
          />
        </Portal>
      )}
    </Show>
  );
}

async function openCreatePalette() {
  const { setCreateMenuOpen } = await import('@app/features/command/Launcher');
  setCreateMenuOpen(true);
}

/**
 * Shared desktop New action, including polymorphic dropdown triggers. Inside
 * an `@container/split-header` 600px or narrower it shows only its icon (and
 * its caret, for a menu), unless the host controls fitting with `iconOnly`.
 */
export function ViewCreateButton(
  props: ButtonProps & {
    /** `panel`: only the window's side panel's New, for a page without a sidebar. */
    presentation?: 'sidebar' | 'toolbar' | 'panel';
    menu?: boolean;
    iconOnly?: boolean;
  }
) {
  const [local, rest] = splitProps(props, [
    'presentation',
    'menu',
    'iconOnly',
    'class',
    'children',
    'aria-label',
    'tooltip',
  ]);
  const inNavigation = useInNavigationPanel();
  const hosted = useNavigationPanelHost();
  // With the side panel there, a page's New is the panel's (its sidebar or a
  // `panel` New gives it), so a toolbar New in the title row shows nothing.
  // Without the panel (a second split, a popover) it stays in the row, so a
  // page never loses its New.
  const inTitleRow = useInTitleRowExtras();
  const givenToPanel = () =>
    inTitleRow() &&
    hosted() &&
    local.presentation !== 'sidebar' &&
    local.presentation !== 'panel';
  const presentation = () => local.presentation;
  const sidebar = () => presentation() === 'sidebar';
  const inPanel = () =>
    presentation() === 'panel' ? hosted() : sidebar() && inNavigation();
  const label = () => local['aria-label'] ?? t('create.new');
  const [labelElement, setLabelElement] = createSignal<HTMLSpanElement>();
  const labelSize = createElementSize(labelElement);
  // A plain accessor: a conditional written in the JSX prop compiles to a
  // memo, which Tooltip's event handlers would create outside any root.
  const tooltip = () => {
    if (sidebar() || typeof local.tooltip === 'object') return local.tooltip;
    if (local.tooltip && local.tooltip !== t('create.new')) {
      return local.tooltip;
    }
    return {
      content: local.tooltip ?? label(),
      get disabled() {
        const element = labelElement();
        return (
          !local.iconOnly &&
          (labelSize.width ?? 0) > 0 &&
          !!element &&
          element.scrollWidth <= element.clientWidth
        );
      },
    };
  };

  // The navigation's New opens the app-wide create palette (the same one as
  // C), centred on screen, rather than the view's own menu; each view keeps
  // its menu on the New in its title row. Only the palette: its first option,
  // New chat, is what starts a chat.
  const sidebarRest = () => {
    const {
      onClick: _click,
      onMouseDown: _mouseDown,
      onPointerDown: _pointerDown,
      onKeyDown: _keyDown,
      ...others
    } = rest as typeof rest & Record<string, unknown>;
    return others;
  };

  // The window's panel has the one New, and it creates what this page lists.
  return (
    <Switch>
      <Match when={inPanel()}>
        <PagePanelNew {...rest} aria-label={label()} />
      </Match>
      <Match when={presentation() !== 'panel' && !givenToPanel()}>
        <Button
          {...(sidebar() ? sidebarRest() : rest)}
          onClick={
            sidebar()
              ? () => fireAndForget(openCreatePalette(), 'view-sidebar-new')
              : (rest.onClick as ButtonProps['onClick'])
          }
          aria-haspopup={sidebar() ? 'dialog' : rest['aria-haspopup']}
          // The navigation's New is the matte black button with a fat +, as
          // Drive's "+ New"; views keep the primary New in their title rows.
          variant={sidebar() ? 'secondary' : 'primary'}
          size={local.iconOnly ? 'icon-md' : 'md'}
          aria-label={label()}
          tooltip={tooltip()}
          class={cn(
            sidebar() && SIDEBAR_NEW_BUTTON_CLASS,
            !sidebar() &&
              local.iconOnly === undefined &&
              !local.menu &&
              '@max-[600px]/split-header:w-8 @max-[600px]/split-header:px-0',
            local.class
          )}
        >
          <Show when={sidebar()} fallback={<PlusIcon class="size-4" />}>
            <SidebarNewIcon />
          </Show>
          <Show when={!local.iconOnly}>
            <span
              ref={setLabelElement}
              class={cn(
                'truncate',
                !sidebar() &&
                  local.iconOnly === undefined &&
                  '@max-[600px]/split-header:hidden'
              )}
            >
              {t('create.new')}
            </span>
          </Show>
          <Show when={local.menu && !local.iconOnly && !sidebar()}>
            <CaretDownIcon class="size-3" />
          </Show>
        </Button>
      </Match>
    </Switch>
  );
}
