import type { ViewSwitcherProps } from '@app/components/view-shell';
import { ComposerModeItems } from '@app/features/agents-view/components/ComposerModeItems';
import type { AgentsMode } from '@app/features/agents-view/core/mode';
import { composerMode } from '@app/features/agents-view/primitives/workspace-mode';
import { useAnalytics } from '@app/lib/analytics/analytics-context';
import { SplitPanelContext } from '@components/app/split-layout/context';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import CaretDownIcon from '@icon/system/regular/caret-down.svg';
import { Dropdown } from '@ui';
import { Show, useContext } from 'solid-js';

/**
 * Home's title is the composer mode, "Chat" or "Code", and opens a menu of
 * just those two, as ChatGPT's model menu. The rail's destinations live in
 * the sidebar's ... menu, so other views show their name as plain text.
 */
export function ViewSwitcher(props: ViewSwitcherProps) {
  const panel = useContext(SplitPanelContext);
  // Touch devices navigate with the dock, and popovers can't replace content.
  if (!panel || isTouchDevice() || panel.handle.isPopover()) {
    return <>{props.fallback ?? props.children}</>;
  }
  const analytics = useAnalytics();
  const onHome = () => {
    const current = panel.handle.content().id;
    return current === 'home' || current === 'agents';
  };
  const pickedMode = (mode: AgentsMode) =>
    analytics.track('sidebar_click', {
      view: `mode-${mode}`,
      source: 'view_switcher',
    });

  // Size to the label so short names stay whole. Cap with `max-w-full` only
  // when the title row has a real width; a percentage `calc` treats an
  // indefinite parent as 0 and collapses "Chat" to "C…".
  return (
    <Show when={onHome()} fallback={<>{props.fallback ?? props.children}</>}>
      <Dropdown placement="bottom-start">
        <Dropdown.Trigger
          variant="ghost"
          size="sm"
          class="w-max min-w-0 max-w-full"
          data-view-switcher=""
        >
          <span class="flex min-w-0 items-center gap-2 text-sm font-semibold tracking-[-0.03em] text-ink">
            <span class="truncate">
              {composerMode() === 'code' ? 'Code' : 'Chat'}
            </span>
          </span>
          <CaretDownIcon class="size-3 shrink-0 transition-transform in-data-expanded:rotate-180" />
        </Dropdown.Trigger>
        <Dropdown.Content class="min-w-[16rem]">
          <ComposerModeItems onPicked={pickedMode} />
        </Dropdown.Content>
      </Dropdown>
    </Show>
  );
}
