import { Key } from '@solid-primitives/keyed';
import { type JSX, Show } from 'solid-js';
import type { AgentConversationEntity } from '../../core/recent-conversations';
import type { ConversationSectionsController } from '../../primitives/conversation-sections-controller';
import { ConversationSectionBlock } from './section-block';
import { SectionMenu } from './section-menu';

/**
 * The user's sections, stacked. Each section is kept by its id, so a change
 * to the document (a rename, a filing, a save) updates sections in place and
 * never rebuilds one, which would close its open menu and fold its rows.
 */
export function ConversationSectionList(props: {
  controller: ConversationSectionsController;
  hasUnread: (item: AgentConversationEntity) => boolean;
  renderRow: (item: AgentConversationEntity) => JSX.Element;
  /** Leave out sections with no rows (while searching or filtering). */
  hideEmpty?: boolean;
  phone?: boolean;
  /** Wraps each section, e.g. in a card. */
  frame?: (section: JSX.Element) => JSX.Element;
}) {
  const controller = () => props.controller;
  return (
    <Key each={controller().sections()} by={(entry) => entry.section.id}>
      {(entry) => {
        const block = (
          <ConversationSectionBlock
            phone={props.phone}
            section={entry().section}
            items={entry().items}
            suggested={controller().suggested()}
            hasUnread={props.hasUnread}
            renderRow={props.renderRow}
            onOpenChange={(open) =>
              controller().setOpen(entry().section.id, open)
            }
            onNewChat={() => controller().newChat(entry().section)}
            onDropConversation={(identity) =>
              controller().moveByIdentity(identity, entry().section.id)
            }
            onKeep={controller().keep}
            onUndo={controller().undo}
            menu={
              <SectionMenu
                name={entry().section.name}
                sort={entry().section.sort}
                canMarkRead={controller().canMarkRead(entry().section)}
                canArchive={controller().canArchive(entry().section)}
                onRename={() => controller().rename(entry().section)}
                onSort={(sort) =>
                  controller().setSort(entry().section.id, sort)
                }
                onMarkAllRead={() => controller().markAllRead(entry().section)}
                onArchive={() => controller().archiveAll(entry().section)}
                onNewSection={() => controller().newSection()}
                onRemove={() => controller().remove(entry().section.id)}
              />
            }
          />
        );
        return (
          <Show when={!props.hideEmpty || entry().items.length > 0}>
            {props.frame ? props.frame(block) : block}
          </Show>
        );
      }}
    </Key>
  );
}
