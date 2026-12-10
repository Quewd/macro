import { ViewShell, ViewSidebar } from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import { MobileWebTopBar } from '@components/app/mobile/mobile-web-menu-parts';
import { isMobileWeb } from '@core/mobile/isMobileWeb';
import { type JSX, Show } from 'solid-js';

export function ChannelsViewMain(props: {
  mobileLayout: boolean;
  /** Wide touch with nothing open: the list's Show sidebar pill leads Main. */
  sidebarToggle?: boolean;
  children: JSX.Element;
}) {
  return (
    <ViewShell.Main
      class="relative overflow-hidden"
      style={
        props.mobileLayout
          ? {
              // The phone website's top bar sits above the list.
              '--mobile-content-inset-top': isMobileWeb()
                ? 'calc(var(--safe-top, 0px) + 3.5rem)'
                : 'var(--safe-top, 0px)',
            }
          : undefined
      }
    >
      <Show when={props.mobileLayout && isMobileWeb()}>
        <MobileWebTopBar title={t('nav.messages')} />
      </Show>
      <Show when={props.sidebarToggle}>
        <ViewShell.Header class="empty:hidden">
          <ViewSidebar.Toggle action="expand" presentation="pill" />
        </ViewShell.Header>
      </Show>
      {props.children}
    </ViewShell.Main>
  );
}
