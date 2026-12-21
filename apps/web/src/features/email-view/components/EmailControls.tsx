import { ListFilterDropdown } from '@app/components/view-shell';
import { ASK_IQ_INSTRUCTIONS } from '@app/components/view-shell/page-controls-ask-iq';
import { PageControlsMenu } from '@app/components/view-shell/page-controls-menu';
import { t } from '@app/lib/i18n';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import ColumnsIcon from '@icon/system/regular/columns.svg';
import { Dropdown } from '@ui';
import { CheckIcon } from '@ui/icons';
import { Show } from 'solid-js';
import { EMAIL_FOCUS_SORT_OPTIONS } from '../constants';
import { useEmailView } from '../email-view-context';
import { useEmailFilters } from '../filters/use-email-filters';
import { EmailInboxMenu, useInboxSelection } from './EmailInboxSelector';

export type EmailControlsProps = {
  /** Controlled filter-menu state, so the header's `f` hotkey can open it. */
  filterOpen?: boolean;
  onFilterOpenChange?: (open: boolean) => void;
};

/**
 * Mail's view options as the title row's floating menu: Ask iQ, Filter, the
 * inbox, the Focus sort and the reading pane. Filter and the inbox drop their
 * own menus from the sliders button.
 */
export function EmailControls(props: EmailControlsProps) {
  const filters = useEmailFilters();
  const { state, setFocusSort, readingPane, setReadingPane } = useEmailView();
  const inboxes = useInboxSelection();

  return (
    <PageControlsMenu
      askIq={{
        instructions: ASK_IQ_INSTRUCTIONS.email,
        query: () => state.search,
      }}
      filter={{
        activeCount: filters.activeCount(),
        onOpen: () => props.onFilterOpenChange?.(true),
        control: (
          <ListFilterDropdown
            label="Filter email"
            activeCount={filters.activeCount()}
            open={props.filterOpen}
            onOpenChange={props.onFilterOpenChange}
            groups={filters.groups()}
            isSelected={filters.isSelected}
            selectedIds={filters.selectedIds}
            isGroupActive={filters.isGroupActive}
            onSelectionChange={filters.setSelected}
            onGroupSelectionChange={filters.setGroupSelection}
            onClear={filters.clear}
          />
        ),
      }}
      linked={
        inboxes.hasMultipleInboxes()
          ? [{ label: t('viewMenus.inbox'), control: <EmailInboxMenu /> }]
          : []
      }
      choices={
        state.tab === 'focus'
          ? [
              {
                key: 'sort',
                label: t('viewMenus.sort'),
                value: state.focusSort,
                options: EMAIL_FOCUS_SORT_OPTIONS,
                onChange: (sort) =>
                  setFocusSort(sort as typeof state.focusSort),
              },
            ]
          : []
      }
    >
      <Show when={!isTouchDevice()}>
        <Dropdown.CheckboxItem
          checked={readingPane()}
          onChange={setReadingPane}
          closeOnSelect
        >
          <ColumnsIcon class="size-4 shrink-0" aria-hidden="true" />
          <span class="flex-1">{t('viewMenus.readingPane')}</span>
          <Dropdown.ItemIndicator>
            <CheckIcon class="size-3.5 text-accent" />
          </Dropdown.ItemIndicator>
        </Dropdown.CheckboxItem>
      </Show>
    </PageControlsMenu>
  );
}
