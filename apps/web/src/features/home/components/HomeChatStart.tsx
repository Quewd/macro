import {
  useViewShell,
  ViewShell,
  ViewSidebar,
} from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import { DebugSuspense } from '@channel/DebugSuspense';
import { PanelViewSwitcher } from '@components/app/sidebar-next/view-switcher';
import { MobileWebSearchButton } from '@components/app/mobile/MobileWebSearchButton';
import { MobileWebTopBar } from '@components/app/mobile/mobile-web-menu-parts';
import { DragDropWrapper } from '@core/component/AI/component/DragDrop';
import { ChatInputProvider } from '@core/component/AI/context';
import { isMobileWeb } from '@core/mobile/isMobileWeb';
import { Show } from 'solid-js';
import { HomeAgentComposer } from '../home-agent-composer';

/** Desktop Home's idle pane: the agent composer, nothing below it. */
export function HomeChatStart() {
  const shell = useViewShell();
  const showHomeTopBar = () =>
    !isMobileWeb() && (shell.aside.isCollapsed() || shell.aside.isOverlay());
  return (
    <ChatInputProvider>
      <Show when={isMobileWeb()}>
        <MobileWebTopBar
          // The desktop side panel's "Home ▾" destination menu, so both
          // surfaces open the same menu; Chat / Code sits in the composer.
          title={<PanelViewSwitcher class="pointer-events-auto mx-auto" />}
          trailing={<MobileWebSearchButton />}
        />
      </Show>
      <Show when={showHomeTopBar()}>
        <ViewShell.TopBar>
          <ViewSidebar.Title caret={false}>
            {t('nav.newChat')}
          </ViewSidebar.Title>
        </ViewShell.TopBar>
      </Show>
      <DragDropWrapper class="relative min-h-0 min-w-0 flex-1 overflow-y-auto px-6">
        <div class="flex h-full min-h-0 min-w-0 flex-col">
          {/*
            Agents new conversation sits under ViewShell.TopBar (h-12) and
            anchors the greeting above center with .newchat padding 24/64. Home only renders that bar
            when the list is collapsed, so reserve the same offset here.
          */}
          <Show when={!showHomeTopBar() && !isMobileWeb()}>
            <div
              class="h-12 shrink-0"
              aria-hidden="true"
              data-home-composer-topbar-align=""
            />
          </Show>
          <div
            class="mx-auto grid min-h-64 min-w-0 w-full max-w-180 flex-1 grid-cols-1 grid-rows-[max(0px,calc(40%-60px))_auto_1fr] pt-6 pb-16"
            data-home-composer-align="agents"
          >
            <div class="self-end" />
            <div class="min-w-0">
              <DebugSuspense
                name="Home.agent-composer"
                fallback={<div class="min-h-24" />}
              >
                <HomeAgentComposer autoFocus={false} />
              </DebugSuspense>
            </div>
            <div />
          </div>
        </div>
      </DragDropWrapper>
    </ChatInputProvider>
  );
}
