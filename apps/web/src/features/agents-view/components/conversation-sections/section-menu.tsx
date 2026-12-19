import { ViewSidebar } from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import {
  ContextMenuContent,
  MENU_ITEM_CLASS,
  MenuGroup,
  MenuItem,
  MenuSeparator,
  SubTrigger,
} from '@core/component/ContextMenu';
import { isTouchDevice } from '@core/mobile/isTouchDevice';
import DotsIcon from '@icon/system/regular/dots-three.svg';
import { ContextMenu } from '@kobalte/core/context-menu';
import { DropdownMenu } from '@kobalte/core/dropdown-menu';
import { Dropdown, SingleSelectCheck } from '@ui';
import { For, Show } from 'solid-js';
import type { SectionSort } from '../../core/conversation-sections';

export type SectionMenuActions = {
  onRename: () => void;
  onSort: (sort: SectionSort) => void;
  onMarkAllRead: () => void;
  onArchive: () => void;
  onNewSection: () => void;
  onRemove: () => void;
};

const SORTS: { value: SectionSort; label: () => string }[] = [
  {
    value: 'updated',
    label: () => t('conversationSections.sortRecentActivity'),
  },
  { value: 'created', label: () => t('conversationSections.sortDateCreated') },
  { value: 'name', label: () => t('conversationSections.sortName') },
];

function SortRadios(props: {
  sort: SectionSort;
  onSort: (sort: SectionSort) => void;
}) {
  return (
    <ContextMenu.RadioGroup
      value={props.sort}
      onChange={(value) => {
        const option = SORTS.find((sort) => sort.value === value);
        if (option) props.onSort(option.value);
      }}
    >
      <For each={SORTS}>
        {(option) => (
          <ContextMenu.RadioItem
            class={MENU_ITEM_CLASS}
            value={option.value}
            closeOnSelect
          >
            <span class="flex-1">{option.label()}</span>
            <SingleSelectCheck active={props.sort === option.value} />
          </ContextMenu.RadioItem>
        )}
      </For>
    </ContextMenu.RadioGroup>
  );
}

/** The section's "..." menu: rename, sort, mark read, archive, new, remove. */
export function SectionMenu(
  props: SectionMenuActions & {
    name: string;
    sort: SectionSort;
    canMarkRead: boolean;
    canArchive: boolean;
  }
) {
  const label = () =>
    t('conversationSections.optionsFor', { name: props.name });
  return (
    <Dropdown placement="bottom-end">
      <Dropdown.Trigger
        aria-label={label()}
        tooltip={label()}
        as={ViewSidebar.Control}
        variant="ghost"
        size="icon-sm"
        data-section-menu=""
        onMouseDown={(event: MouseEvent) => event.stopPropagation()}
      >
        <DotsIcon class="size-3.5" />
      </Dropdown.Trigger>
      <DropdownMenu.Portal>
        <ContextMenuContent
          contentComponent={DropdownMenu.Content}
          class="min-w-48 max-w-[calc(100vw-1rem)]"
          onCloseAutoFocus={(event) => {
            if (document.querySelector('[role="dialog"]'))
              event.preventDefault();
          }}
        >
          <MenuGroup>
            <MenuItem
              text={t('conversationSections.rename')}
              onClick={props.onRename}
            />
            <Show
              when={!isTouchDevice()}
              fallback={
                <>
                  <div class="px-2 pt-1.5 pb-0.5 text-xs font-medium text-ink-muted">
                    {t('conversationSections.sortBy')}
                  </div>
                  <SortRadios sort={props.sort} onSort={props.onSort} />
                </>
              }
            >
              <ContextMenu.Sub>
                <SubTrigger text={t('conversationSections.sortBy')} />
                <ContextMenuContent submenu class="min-w-44">
                  <MenuGroup>
                    <SortRadios sort={props.sort} onSort={props.onSort} />
                  </MenuGroup>
                </ContextMenuContent>
              </ContextMenu.Sub>
            </Show>
          </MenuGroup>
          <MenuSeparator />
          <MenuGroup>
            <MenuItem
              text={t('conversationSections.markAllRead')}
              disabled={!props.canMarkRead}
              onClick={props.onMarkAllRead}
            />
            <MenuItem
              text={t('conversationSections.archiveChats')}
              disabled={!props.canArchive}
              onClick={props.onArchive}
            />
          </MenuGroup>
          <MenuSeparator />
          <MenuGroup>
            <MenuItem
              text={t('conversationSections.newSection')}
              onClick={props.onNewSection}
            />
            <MenuItem
              text={t('conversationSections.removeSection')}
              onClick={props.onRemove}
            />
          </MenuGroup>
        </ContextMenuContent>
      </DropdownMenu.Portal>
    </Dropdown>
  );
}
