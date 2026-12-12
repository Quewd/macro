import { PanelFilterTrigger } from '@app/components/view-shell/PanelFilterTrigger';
import { t } from '@app/lib/i18n';
import CheckIcon from '@icon/system/regular/check.svg';
import { Dropdown } from '@ui';
import { For } from 'solid-js';
import type { InboxCategory, InboxStatus } from '../core/inbox-filters';
import { INBOX_FILTER_GROUPS } from './inbox-filter-groups';

export type InboxFilterProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isSelected: (category: InboxCategory) => boolean;
  isOnly: (category: InboxCategory) => boolean;
  activeCount: number;
  hasTypeFilter: boolean;
  onSelectedChange: (category: InboxCategory, selected: boolean) => void;
  onOnly: (category: InboxCategory) => void;
  onNone: () => void;
  onReset: () => void;
};

const STATUSES: readonly InboxStatus[] = ['all', 'unread'];

/**
 * All or Unread, then the kinds: checkmarks describe the visible ones; Only
 * and All replace the selection.
 */
export function InboxFilterMenu(
  props: InboxFilterProps & {
    status: InboxStatus;
    onStatusChange: (status: InboxStatus) => void;
    /** Shows every kind again, and read notifications too. */
    onResetAll: () => void;
  }
) {
  const activeCount = () =>
    props.activeCount + (props.status === 'unread' ? 1 : 0);
  return (
    <Dropdown
      placement="bottom-end"
      open={props.open}
      onOpenChange={props.onOpenChange}
    >
      <PanelFilterTrigger
        label={t('notificationsInbox.filter')}
        activeCount={activeCount()}
      />
      <Dropdown.Content class="min-w-64 max-w-80">
        <Dropdown.RadioGroup
          aria-label={t('notificationsInbox.status')}
          value={props.status}
          onChange={(value) => {
            const status = STATUSES.find((option) => option === value);
            if (status) props.onStatusChange(status);
          }}
        >
          <For each={STATUSES}>
            {(status) => (
              <Dropdown.RadioItem value={status} closeOnSelect>
                <span class="flex-1">
                  {status === 'all'
                    ? t('notificationsInbox.statusAll')
                    : t('notificationsInbox.statusUnread')}
                </span>
                <Dropdown.ItemIndicator>
                  <CheckIcon class="size-3.5 text-accent" />
                </Dropdown.ItemIndicator>
              </Dropdown.RadioItem>
            )}
          </For>
        </Dropdown.RadioGroup>
        <Dropdown.Separator class="my-1 border-t border-edge-divider" />
        <div class="flex items-center justify-between gap-2 px-1">
          <Dropdown.Item
            class="w-auto"
            closeOnSelect={false}
            onSelect={props.onReset}
          >
            {t('notificationsInbox.selectAll')}
          </Dropdown.Item>
          <Dropdown.Item
            class="w-auto"
            closeOnSelect={false}
            onSelect={props.onNone}
          >
            {t('notificationsInbox.selectNone')}
          </Dropdown.Item>
        </div>
        <Dropdown.Separator class="my-1 border-t border-edge-divider" />
        <Dropdown.Group>
          <Dropdown.GroupLabel>
            {t('notificationsInbox.type')}
          </Dropdown.GroupLabel>
          <For each={INBOX_FILTER_GROUPS[0].options}>
            {(option) => (
              <Dropdown.MultiSelectItem
                label={option.label}
                checked={props.isSelected(option.id)}
                onChange={(checked) =>
                  props.onSelectedChange(option.id, checked)
                }
                onOnly={() => props.onOnly(option.id)}
                onlyLabel={
                  props.isOnly(option.id)
                    ? t('notificationsInbox.statusAll')
                    : t('notificationsInbox.only')
                }
                onlyAriaLabel={
                  props.isOnly(option.id)
                    ? t('notificationsInbox.selectAll')
                    : t('notificationsInbox.selectOnly', {
                        category: option.label,
                      })
                }
              >
                {option.icon?.()}
                <span class="min-w-0 truncate">{option.label}</span>
              </Dropdown.MultiSelectItem>
            )}
          </For>
        </Dropdown.Group>
        <Dropdown.Separator class="my-1 border-t border-edge-divider" />
        <Dropdown.Item
          closeOnSelect={false}
          disabled={!props.hasTypeFilter && props.status === 'all'}
          onSelect={props.onResetAll}
        >
          {t('notificationsInbox.resetFilters')}
        </Dropdown.Item>
      </Dropdown.Content>
    </Dropdown>
  );
}
