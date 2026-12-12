import { useViewControlHotkeys } from '@app/components/view-shell';
import { PanelFilterTrigger } from '@app/components/view-shell/PanelFilterTrigger';
import { useInNavigationPanel } from '@app/components/view-shell/view-shell-context';
import { t } from '@app/lib/i18n';
import { useSplitPanelOrThrow } from '@components/app/split-layout/layoutUtils';
import CheckIcon from '@icon/system/regular/check.svg';
import { Button, Dropdown } from '@ui';
import { createSignal, For, Show } from 'solid-js';
import { INBOX_FILTERS } from '../../core/inbox-filter';
import { useChannelsRail } from './ChannelsRailContext';

function Menu() {
  const rail = useChannelsRail();
  const panel = useSplitPanelOrThrow();
  const [open, setOpen] = createSignal(false);
  useViewControlHotkeys({
    scopeId: panel.splitHotkeyScope,
    enabled: panel.isPanelActive,
    filter: {
      description: t('channelSections.filterInbox'),
      run: () => {
        setOpen(true);
      },
    },
  });
  return (
    <Dropdown open={open()} onOpenChange={setOpen} placement="bottom-end">
      <PanelFilterTrigger
        label={t('channelSections.filterInbox')}
        activeCount={rail.inboxFilter() === 'all' ? 0 : 1}
      />
      <Dropdown.Content class="min-w-48 max-w-72">
        <Dropdown.RadioGroup
          value={rail.inboxFilter()}
          onChange={(id) => {
            const filter = INBOX_FILTERS.find((option) => option === id);
            if (filter) rail.setInboxFilter(filter);
          }}
        >
          <For each={INBOX_FILTERS}>
            {(filter) => (
              <Dropdown.RadioItem value={filter} closeOnSelect>
                <span class="flex-1">
                  {t(`channelSections.inboxFilter_${filter}`)}
                </span>
                <Dropdown.ItemIndicator>
                  <CheckIcon class="size-3.5 text-accent" />
                </Dropdown.ItemIndicator>
              </Dropdown.RadioItem>
            )}
          </For>
        </Dropdown.RadioGroup>
      </Dropdown.Content>
    </Dropdown>
  );
}

/** Which conversations the side panel's inbox lists. */
export function InboxFilterMenu() {
  const inPanel = useInNavigationPanel();
  return (
    <Show when={inPanel()}>
      <Menu />
    </Show>
  );
}

/** In place of rows when no conversation is under the chosen filter. */
export function InboxFilterEmpty() {
  const rail = useChannelsRail();
  return (
    <div class="flex flex-col items-center gap-3 px-4 pt-10 text-center text-sm text-ink-muted">
      <span>{t(`channelSections.inboxEmpty_${rail.inboxFilter()}`)}</span>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => rail.setInboxFilter('all')}
      >
        {t('channelSections.showAllConversations')}
      </Button>
    </div>
  );
}
