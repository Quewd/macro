import { Popover as KobaltePopover } from '@kobalte/core/popover';
import { type ComponentProps, splitProps } from 'solid-js';
import { cn } from '../utils/classname';
import { MenuLayer } from './Layer';
import type { SurfaceProps } from './Surface';

/*
<Popover placement="bottom-start">
  <Popover.Trigger>Filters</Popover.Trigger>
  <Popover.Content class="w-80 p-3">…</Popover.Content>
</Popover>

A floating panel that holds anything (search suggestions, a form, a slider
group) with the same chrome as `Dropdown`: one click on the trigger opens it,
a second click or a click outside closes it, Escape closes it, and it floats
over the page in a portal. Use `Dropdown` when the content is a list of
actions; use this when it is not.
*/

type PortalMount = ComponentProps<typeof KobaltePopover.Portal>['mount'];

export type PopoverProps = ComponentProps<typeof KobaltePopover>;
export type PopoverContentProps = ComponentProps<
  typeof KobaltePopover.Content
> & {
  depth?: SurfaceProps['depth'];
  mount?: PortalMount;
};

function PopoverRoot(props: PopoverProps) {
  const [local, rest] = splitProps(props, ['gutter']);
  return <KobaltePopover gutter={local.gutter ?? 6} {...rest} />;
}

function PopoverContent(props: PopoverContentProps) {
  const [local, rest] = splitProps(props, ['class', 'depth', 'mount']);
  return (
    <KobaltePopover.Portal mount={local.mount}>
      <MenuLayer depth={local.depth}>
        <KobaltePopover.Content
          class={cn(
            'menu-panel max-h-(--kb-popper-content-available-height) max-w-[min(var(--kb-popper-content-available-width),calc(100vw-1rem))] overflow-y-auto',
            local.class
          )}
          {...rest}
        />
      </MenuLayer>
    </KobaltePopover.Portal>
  );
}

export const Popover = Object.assign(PopoverRoot, {
  Trigger: KobaltePopover.Trigger,
  Anchor: KobaltePopover.Anchor,
  Content: PopoverContent,
  Title: KobaltePopover.Title,
  Description: KobaltePopover.Description,
  CloseButton: KobaltePopover.CloseButton,
  Arrow: KobaltePopover.Arrow,
});
