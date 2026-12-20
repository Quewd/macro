import { createListController } from '@app/components/list';
import {
  resolveEntityActionViewContext,
  toEntityActionListState,
} from '@app/features/next-soup/actions';
import { SoupEntityContextMenu } from '@app/features/soup';
import { t } from '@app/lib/i18n';
import {
  ContextMenuContent,
  ContextMenuTrigger,
  MenuItem,
} from '@core/component/ContextMenu';
import type { ProjectEntity } from '@entity';
import FolderIcon from '@icon/system/regular/folder.svg';
import { ContextMenu } from '@kobalte/core/context-menu';
import type { JSX } from 'solid-js';
import type { LandingItem } from '../../components/redesign/drive-category-cards';

/**
 * The right-click menu of an item on the Assets landing. An own folder gets
 * the same actions as its row in a folder list; a category (Recent, Projects,
 * ...) is a place, not an item, so its menu only opens it. Either way the
 * landing's "Create in Assets" menu stays for the space around them.
 */
export function landingItemMenu(item: LandingItem, children: JSX.Element) {
  // Grid tiles sit in a grid cell; list rows stack.
  const triggerClass = item.grid ? 'grid min-w-0' : 'h-auto';
  if (item.kind === 'folder') {
    return (
      <LandingFolderMenu
        entity={item.folder.entity}
        onOpen={item.folder.onOpen}
        class={triggerClass}
      >
        {children}
      </LandingFolderMenu>
    );
  }
  return (
    <LandingCardMenu onOpen={item.card.onOpen} class={triggerClass}>
      {children}
    </LandingCardMenu>
  );
}

function LandingFolderMenu(props: {
  entity: ProjectEntity;
  onOpen: () => void;
  class: string;
  children: JSX.Element;
}) {
  const controller = createListController<ProjectEntity>({
    items: () => [props.entity],
    getKey: (entity) => entity.id,
    onActivate: () => props.onOpen(),
  });
  const list = toEntityActionListState({
    controller,
    getEntity: (entity) => entity,
  });
  const viewContext = () =>
    resolveEntityActionViewContext({
      activeListView: 'documents',
      activeTab: 'all',
    });
  return (
    <SoupEntityContextMenu
      as="div"
      class={props.class}
      entity={props.entity}
      list={list}
      selectedEntities={() => [props.entity]}
      viewContext={viewContext()}
      viewedProjectId={undefined}
    >
      {props.children}
    </SoupEntityContextMenu>
  );
}

function LandingCardMenu(props: {
  onOpen: () => void;
  class: string;
  children: JSX.Element;
}) {
  return (
    <ContextMenu>
      <ContextMenuTrigger as="div" class={props.class}>
        {props.children}
      </ContextMenuTrigger>
      <ContextMenu.Portal>
        <ContextMenuContent>
          <MenuItem
            text={t('entityActions.open')}
            icon={FolderIcon}
            onClick={props.onOpen}
          />
        </ContextMenuContent>
      </ContextMenu.Portal>
    </ContextMenu>
  );
}

