import { ViewSidebar } from '@app/components/view-shell';
import { t } from '@app/lib/i18n';
import {
  ContextMenuContent,
  MenuItem,
  SubTrigger,
} from '@core/component/ContextMenu';
import FolderIcon from '@icon/system/regular/folder-simple.svg';
import { ContextMenu } from '@kobalte/core/context-menu';
import { DropdownMenu } from '@kobalte/core/dropdown-menu';
import { Dropdown } from '@ui';
import { For, Show } from 'solid-js';
import type { ConversationSectionRecord } from '../../core/conversation-sections';

/** "Move to section" submenu for a conversation's context menu. */
export function MoveToSectionItems(props: {
  sections: readonly ConversationSectionRecord[];
  current: string | null;
  onMove: (section: string | null) => void;
}) {
  return (
    <Show when={props.sections.length > 0}>
      <ContextMenu.Sub>
        <SubTrigger text={t('conversationSections.moveToSection')} />
        <ContextMenuContent submenu class="min-w-44">
          <For each={props.sections}>
            {(section) => (
              <MenuItem
                text={section.name}
                disabled={props.current === section.id}
                onClick={() => props.onMove(section.id)}
              />
            )}
          </For>
          <MenuItem
            text={t('conversationSections.moveRecent')}
            disabled={props.current === null}
            onClick={() => props.onMove(null)}
          />
        </ContextMenuContent>
      </ContextMenu.Sub>
    </Show>
  );
}

/** Phone: a button on the row that opens the same choices (no context menu there). */
export function MoveToSectionButton(props: {
  name: string;
  sections: readonly ConversationSectionRecord[];
  current: string | null;
  onMove: (section: string | null) => void;
}) {
  const label = () =>
    t('conversationSections.moveThread', { name: props.name });
  return (
    <Dropdown placement="bottom-end">
      <Dropdown.Trigger
        aria-label={label()}
        data-move-to-section=""
        as={ViewSidebar.Control}
        variant="ghost"
        size="icon-sm"
      >
        <FolderIcon class="size-4 text-ink-muted" />
      </Dropdown.Trigger>
      <DropdownMenu.Portal>
        <ContextMenuContent
          contentComponent={DropdownMenu.Content}
          class="min-w-48"
        >
          <For each={props.sections}>
            {(section) => (
              <MenuItem
                text={section.name}
                disabled={props.current === section.id}
                onClick={() => props.onMove(section.id)}
              />
            )}
          </For>
          <MenuItem
            text={t('conversationSections.moveRecent')}
            disabled={props.current === null}
            onClick={() => props.onMove(null)}
          />
        </ContextMenuContent>
      </DropdownMenu.Portal>
    </Dropdown>
  );
}
