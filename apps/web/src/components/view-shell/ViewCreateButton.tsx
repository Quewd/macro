import { t } from '@app/lib/i18n';
import { fireAndForget } from '@core/util/fireAndForget';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import PlusIcon from '@icon/system/regular/plus.svg';
import { createElementSize } from '@solid-primitives/resize-observer';
import { Button, type ButtonProps, cn } from '@ui';
import { createSignal, Show, splitProps } from 'solid-js';
import { ViewSidebar } from './ViewSidebar';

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
    presentation?: 'sidebar' | 'toolbar';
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
  const sidebar = () => local.presentation === 'sidebar';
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
  // its menu on the New in its title row.
  const sidebarRest = () => {
    const {
      onClick: _click,
      onPointerDown: _pointerDown,
      onKeyDown: _keyDown,
      ...others
    } = rest as typeof rest & Record<string, unknown>;
    return others;
  };

  return (
    <Button
      {...(sidebar() ? sidebarRest() : rest)}
      onClick={
        sidebar()
          ? () => fireAndForget(openCreatePalette(), 'view-sidebar-new')
          : (rest.onClick as ButtonProps['onClick'])
      }
      aria-haspopup={sidebar() ? 'dialog' : rest['aria-haspopup']}
      variant="primary"
      size={local.iconOnly ? 'icon-md' : 'md'}
      aria-label={label()}
      tooltip={tooltip()}
      class={cn(
        sidebar() &&
          'h-(--sidebar-row-height) w-full min-w-0 justify-start gap-(--sidebar-label-gap) px-(--sidebar-item-inset) text-left',
        !sidebar() &&
          local.iconOnly === undefined &&
          !local.menu &&
          '@max-[600px]/split-header:w-8 @max-[600px]/split-header:px-0',
        local.class
      )}
    >
      <Show when={sidebar()} fallback={<PlusIcon class="size-4" />}>
        <ViewSidebar.Icon>
          <PlusIcon class="size-4" />
        </ViewSidebar.Icon>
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
  );
}
