import { t } from '@app/lib/i18n';
import { MobileDrawer } from '@components/app/mobile/MobileDrawer';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import { FolderIcon, ImageIcon } from '@ui/icons';
import {
  type Component,
  createEffect,
  createSignal,
  For,
  type JSX,
  onCleanup,
} from 'solid-js';
import { Dynamic } from 'solid-js/web';

export type StudioMenuItem = {
  id: string;
  label: string;
  icon: Component<JSX.SvgSVGAttributes<SVGSVGElement>>;
  action: () => unknown;
};

/** Icons for the phone ⋯ menu, by what an item opens. */
export const STUDIO_MENU_ICONS = { folder: FolderIcon, tools: ImageIcon };

/**
 * Studio's phone ⋯: the shared header's More button opens this sheet. With
 * no items it registers nothing, so the header shows no ⋯.
 */
export function StudioMenu(props: { items: StudioMenuItem[] }) {
  const panel = useSplitPanelOrThrow();
  const [open, setOpen] = createSignal(false);
  createEffect(() => {
    const opens = () => setOpen(true);
    panel.setTitleFileMenuTrigger(() =>
      props.items.length > 0 ? opens : undefined
    );
  });
  onCleanup(() => panel.setTitleFileMenuTrigger(undefined));
  return (
    <MobileDrawer
      side="bottom"
      open={open()}
      onOpenChange={setOpen}
      preventScroll={false}
      preventScrollbarShift={false}
    >
      <MobileDrawer.Portal>
        <MobileDrawer.Overlay />
        <MobileDrawer.Content aria-label={t('studio.moreActions')}>
          <MobileDrawer.Handle />
          <MobileDrawer.ScrollBody>
            <MobileDrawer.Section>
              <For each={props.items}>
                {(item) => (
                  <MobileDrawer.Item
                    type="button"
                    data-testid={`studio-menu-${item.id}`}
                    onClick={() => {
                      setOpen(false);
                      item.action();
                    }}
                  >
                    <span class="size-4 shrink-0 [&>svg]:size-full">
                      <Dynamic component={item.icon} />
                    </span>
                    {item.label}
                  </MobileDrawer.Item>
                )}
              </For>
            </MobileDrawer.Section>
          </MobileDrawer.ScrollBody>
        </MobileDrawer.Content>
      </MobileDrawer.Portal>
    </MobileDrawer>
  );
}
